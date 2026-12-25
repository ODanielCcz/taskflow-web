package com.danidev.taskflow.task.integration

import com.zaxxer.hikari.HikariDataSource
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.postgresql.PGConnection
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.Connection
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit.SECONDS

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class LiveMigrationTest {
    private val source = HikariDataSource().apply {
        jdbcUrl = "jdbc:tc:taskflowpg:17-bookworm:///live_migration"
        driverClassName = "org.testcontainers.jdbc.ContainerDatabaseDriver"
        maximumPoolSize = 4
    }
    private val db = JdbcTemplate(source)
    private val transaction = TransactionTemplate(DataSourceTransactionManager(source))
    private val owner = UUID.randomUUID()
    private val viewer = UUID.randomUUID()
    private val editor = UUID.randomUUID()

    @BeforeAll
    fun migrate() {
        Flyway.configure().dataSource(source).target("17").load().migrate()
        listOf(owner, viewer, editor).forEach { user(it) }
        listen {
            val flyway = Flyway.configure().dataSource(source).load()
            flyway.migrate()
            assertEquals(0, flyway.migrate().migrationsExecuted)
            expect()
        }
    }

    @AfterAll
    fun close() = source.close()

    private fun user(id: UUID, verified: Boolean = true) {
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',?,now())""", id, "$id@example.test", verified,
        )
    }

    private fun project(member: UUID? = null): UUID {
        val id = UUID.randomUUID()
        db.update("INSERT INTO projects(id,owner_id,name,color,icon) VALUES (?,?,?,'#123456','folder')",
            id, owner, id.toString())
        if (member != null) db.update("INSERT INTO project_members VALUES (?,?,'VIEWER')", id, member)
        return id
    }

    private fun listen(test: Connection.() -> Unit) {
        source.connection.use { listener ->
            listener.createStatement().use {
                it.execute("LISTEN taskflow_live")
                it.execute("LISTEN live_test_barrier")
                try {
                    listener.test()
                } finally {
                    it.execute("UNLISTEN *")
                }
            }
        }
    }

    // A notification committed after the writes delimits the batch, even when it should be empty.
    private fun Connection.expect(vararg expected: String) {
        createStatement().use { it.execute("NOTIFY live_test_barrier") }
        val pg = unwrap(PGConnection::class.java)
        val received = mutableListOf<String>()
        while (true) {
            val batch = pg.getNotifications(5000).orEmpty()
            check(batch.isNotEmpty()) { "PostgreSQL did not deliver the test barrier" }
            for (event in batch) {
                if (event.name == "live_test_barrier") {
                    assertEquals(expected.sorted(), received.sorted())
                    return
                }
                received.add(event.parameter)
            }
        }
    }

    @Test
    fun `bulk changes reach each recipient once only after commit and never after rollback`() {
        val folder = project(viewer)
        listen {
            transaction.executeWithoutResult { tx ->
                db.update("INSERT INTO tasks(id,owner_id,title,status,created_at) VALUES (gen_random_uuid(),?,'Privada','PENDING',now())", owner)
                expect()
                tx.setRollbackOnly()
            }
            expect()
            transaction.executeWithoutResult {
                db.update(
                    """INSERT INTO tasks(id,owner_id,project_id,title,status,created_at)
                       SELECT gen_random_uuid(),?,?,'Confidencial','PENDING',now() FROM generate_series(1,500)""",
                    owner, folder,
                )
                db.update("UPDATE tasks SET description='Privada' WHERE project_id=?", folder)
                expect()
            }
            expect("tasks:$owner", "tasks:$viewer")
            db.update("DELETE FROM tasks WHERE project_id=?", folder)
            expect("tasks:$owner", "tasks:$viewer")
        }
    }

    @Test
    fun `moving a task refreshes both projects then only the new audience sees subtasks trash and restoration`() {
        val from = project(viewer)
        val to = project(editor)
        val task = UUID.randomUUID()
        listen {
            db.update("INSERT INTO tasks(id,owner_id,title,status,created_at) VALUES (?,?,'Privada','PENDING',now())", task, owner)
            expect("tasks:$owner")
            db.update("UPDATE tasks SET project_id=? WHERE id=?", from, task)
            expect("tasks:$owner", "tasks:$viewer")
            db.update("UPDATE tasks SET project_id=? WHERE id=?", to, task)
            expect("tasks:$owner", "tasks:$viewer", "tasks:$editor")
            db.update("INSERT INTO subtasks(id,task_id,title) VALUES (gen_random_uuid(),?,'Nota')", task)
            expect("tasks:$owner", "tasks:$editor")
            db.update("UPDATE subtasks SET done=true WHERE task_id=?", task)
            expect("tasks:$owner", "tasks:$editor")
            db.update("DELETE FROM subtasks WHERE task_id=?", task)
            expect("tasks:$owner", "tasks:$editor")
            db.update("UPDATE tasks SET deleted_at=now() WHERE id=?", task)
            expect("tasks:$owner", "tasks:$editor")
            db.update("UPDATE tasks SET deleted_at=null WHERE id=?", task)
            expect("tasks:$owner", "tasks:$editor")
        }
    }

    @Test
    fun `a member joining during a move out of the project learns to remove the original task`() {
        joinDuringWrite("UPDATE tasks SET project_id=null WHERE id=?")
    }

    @Test
    fun `a member joining during a subtask insertion receives the subsequent task change`() {
        joinDuringWrite("INSERT INTO subtasks(id,task_id,title) VALUES (gen_random_uuid(),?,'Nota')")
    }

    private fun joinDuringWrite(sql: String) {
        val folder = project()
        val task = UUID.randomUUID()
        db.update(
            """INSERT INTO tasks(id,owner_id,project_id,title,status,created_at)
               VALUES (?,?,?,'Compartida','PENDING',now())""", task, owner, folder,
        )
        listen {
            source.connection.use { writer ->
                val pid = writer.unwrap(PGConnection::class.java).backendPID
                val write = transaction.execute {
                    // The acceptance path locks the project before granting access.
                    db.queryForObject("SELECT id FROM projects WHERE id=? FOR UPDATE", UUID::class.java, folder)
                    db.update("INSERT INTO project_members VALUES (?,?,'VIEWER')", folder, viewer)
                    val pending = CompletableFuture.supplyAsync {
                        writer.prepareStatement(sql).use { statement ->
                            statement.queryTimeout = 10
                            statement.setObject(1, task)
                            statement.executeUpdate()
                        }
                    }
                    // Commit only once the writer is waiting for this transaction or already finished.
                    val deadline = System.nanoTime() + SECONDS.toNanos(5)
                    while (!pending.isDone && db.queryForObject(
                        "SELECT pg_backend_pid()=ANY(pg_blocking_pids(?))", Boolean::class.java, pid,
                    ) != true) {
                        check(System.nanoTime() < deadline) { "Concurrent write did not reach the project lock" }
                    }
                    pending
                }
                assertEquals(1, requireNotNull(write).get(12, SECONDS))
            }
            expect("projects:$owner", "projects:$viewer", "access:$viewer", "tasks:$owner", "tasks:$viewer")
        }
    }

    @Test
    fun `access survives removal and cascading project deletion and goes only to affected members`() {
        listen {
            val id = project()
            expect("projects:$owner")
            db.update("INSERT INTO project_members VALUES (?,?,'VIEWER'),(?,?,'EDITOR')", id, viewer, id, editor)
            expect("projects:$owner", "projects:$viewer", "projects:$editor", "access:$viewer", "access:$editor")
            db.update("UPDATE project_members SET role='EDITOR' WHERE project_id=? AND user_id=?", id, viewer)
            expect("projects:$owner", "projects:$viewer", "projects:$editor", "access:$viewer")
            db.update("DELETE FROM project_members WHERE project_id=? AND user_id=?", id, viewer)
            expect("projects:$owner", "projects:$editor", "access:$viewer")
            db.update("DELETE FROM projects WHERE id=?", id)
            expect("projects:$owner", "access:$editor")
        }
    }

    @Test
    fun `only the owner and verified invitee see invitations while project changes also reach members`() {
        val id = project(viewer)
        val invited = UUID.randomUUID()
        user(invited, verified = false)
        listen {
            db.update("INSERT INTO project_invitations(id,project_id,email,role) VALUES (gen_random_uuid(),?,?,'VIEWER')",
                id, "$invited@example.test")
            expect("projects:$owner")
            db.update("UPDATE users SET verified=true WHERE id=?", invited)
            expect("projects:$invited")
            db.update("UPDATE project_invitations SET role='EDITOR' WHERE project_id=?", id)
            expect("projects:$owner", "projects:$invited")
            db.update("UPDATE projects SET archived=true WHERE id=?", id)
            expect("projects:$owner", "projects:$viewer", "projects:$invited")
            db.update("UPDATE projects SET archived=false WHERE id=?", id)
            expect("projects:$owner", "projects:$viewer", "projects:$invited")
            db.update("DELETE FROM project_invitations WHERE project_id=?", id)
            expect("projects:$owner", "projects:$invited")
        }
    }

    @Test
    fun `tag edits reach only members with a visible active task using that tag`() {
        val visible = project(viewer)
        val trash = project(editor)
        db.update(
            """INSERT INTO tasks(id,owner_id,project_id,title,status,created_at,tags,deleted_at)
               VALUES (gen_random_uuid(),?,?,'A','PENDING',now(),'{web}',null),
                      (gen_random_uuid(),?,?,'B','PENDING',now(),'{web}',now())""", owner, visible, owner, trash,
        )
        listen {
            db.update("INSERT INTO task_tags(owner_id,name) VALUES (?,'personal')", owner)
            expect("projects:$owner")
            db.update("UPDATE task_tags SET color='#123456' WHERE owner_id=? AND name='web'", owner)
            expect("projects:$owner", "projects:$viewer")
        }
    }

    @Test
    fun `only revocation disablement and deletion invalidate sessions`() {
        val user = UUID.randomUUID()
        user(user)
        listen {
            db.update("UPDATE users SET name='B', credential_version=credential_version WHERE id=?", user)
            expect()
            db.update("UPDATE users SET credential_version=credential_version+1 WHERE id=?", user)
            expect("sessions:$user")
            db.update("UPDATE users SET status='DISABLED' WHERE id=?", user)
            expect("sessions:$user")
            db.update("DELETE FROM users WHERE id=?", user)
            expect("sessions:$user")
        }
    }
}
