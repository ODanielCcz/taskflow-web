package com.danidev.taskflow.task.integration

import com.zaxxer.hikari.HikariDataSource
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.datasource.DataSourceTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.util.UUID

class DashboardMigrationTest {
    @Test
    fun `V17 indexes existing documents without editing tasks or recording new activity`() {
        HikariDataSource().use { source ->
            source.jdbcUrl = "jdbc:tc:taskflowpg:17-bookworm:///dashboard_migration"
            source.driverClassName = "org.testcontainers.jdbc.ContainerDatabaseDriver"
            source.maximumPoolSize = 3
            val db = JdbcTemplate(source)
            Flyway.configure().dataSource(source).target("16").load().migrate()
            val actor = UUID.randomUUID()
            db.update(
                """INSERT INTO users(id,name,email,password_hash,status,created_at)
                   VALUES (?,'Ana','ana@example.org','unused','ACTIVE',now())""", actor,
            )
            db.update(
                """INSERT INTO tasks(id,owner_id,title,description,category,tags,status,created_at,deleted_at)
                   VALUES (gen_random_uuid(),?,'Uno',null,null,'{}','PENDING',now(),null),
                          (gen_random_uuid(),?,'Dos','','Curso',ARRAY['Vídeo','Audio'],'PENDING',now(),now()),
                          (gen_random_uuid(),?,'Tres','Edición',null,ARRAY['Antigua'],'COMPLETED',now(),null)""",
                actor, actor, actor,
            )
            val activity = "SELECT count(*) FROM project_activity"
            val before = db.queryForObject(activity, Int::class.java)
            val flyway = Flyway.configure().dataSource(source).target("17").load()
            assertEquals(1, flyway.migrate().migrationsExecuted)
            assertEquals(0, flyway.migrate().migrationsExecuted)
            assertEquals(before, db.queryForObject(activity, Int::class.java))
            assertEquals(3, db.queryForObject(
                """SELECT count(*) FROM tasks WHERE version=1 AND
                   search_document =
                   lower(concat_ws(' ',title,description,category,array_to_string(tags,' ')))""",
                Int::class.java,
            ))
            // Changes outside the task editor, such as a tag rename, must also refresh the index.
            db.update("UPDATE tasks SET tags=ARRAY['Actual'] WHERE title='Tres'")
            TransactionTemplate(DataSourceTransactionManager(source)).executeWithoutResult {
                db.execute("SET LOCAL enable_seqscan=off")
                val query = """SELECT title FROM tasks WHERE
                    search_document LIKE ? ESCAPE '!'"""
                assertEquals(listOf("Tres"), db.queryForList(query, String::class.java, "%edición actual%"))
                assertEquals(emptyList<String>(), db.queryForList(query, String::class.java, "%antigua%"))
                assertEquals(listOf("Dos"), db.queryForList(query, String::class.java, "%curso vídeo%"))
            }
        }
    }
}
