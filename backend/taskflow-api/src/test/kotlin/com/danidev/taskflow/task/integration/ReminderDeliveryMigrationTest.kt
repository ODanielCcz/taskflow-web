package com.danidev.taskflow.task.integration

import com.zaxxer.hikari.HikariDataSource
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.jdbc.core.JdbcTemplate
import java.util.UUID

class ReminderDeliveryMigrationTest {
    private lateinit var db: JdbcTemplate

    @Test
    fun `V13 binds only active attempts and leaves the V12 queue intact`() {
        HikariDataSource().use { source ->
            source.jdbcUrl = "jdbc:tc:taskflowpg:17-bookworm:///delivery_migration"
            source.driverClassName = "org.testcontainers.jdbc.ContainerDatabaseDriver"
            source.maximumPoolSize = 3
            db = JdbcTemplate(source)
            Flyway.configure().dataSource(source).target("12").load().migrate()
            val active = seedLegacyDeliveries()
            val result = Flyway.configure().dataSource(source).target("13").load().migrate()
            assertEquals(1, result.migrationsExecuted)
            assertEquals(active, db.queryForList(
                "SELECT id FROM task_reminders WHERE email_delivery_id=id AND NOT email_finalized", UUID::class.java,
            ).toSet())
            assertEquals(6, db.queryForObject("SELECT count(*) FROM task_reminders WHERE email_delivery_id IS NULL", Int::class.java))
            assertEquals(8, db.queryForObject("SELECT count(*) FROM notification_delivery", Int::class.java))
            assertEquals(9, db.queryForObject("SELECT count(*) FROM task_reminders", Int::class.java))
        }
    }

    private fun seedLegacyDeliveries(): Set<UUID> {
        val owner = UUID.randomUUID()
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,created_at)
               VALUES (?,'Ana','ana@example.org','unused','ACTIVE',now())""", owner,
        )
        val active = setOf("RETRY", "RESERVED", "SENDING").map { seed(owner, it, 1) }
        seed(owner, "RESERVED", 0)
        seed(owner, "FAILED", 3)
        seed(owner, "UNKNOWN", 1)
        seed(owner, null, 0)
        seed(owner, "RETRY", 1, "SENT")
        seed(owner, "RETRY", 1, null)
        return active.toSet()
    }

    private fun seed(owner: UUID, state: String?, attempts: Int, status: String? = "CLAIMED"): UUID {
        val task = UUID.randomUUID()
        val reminder = UUID.randomUUID()
        db.update(
            "INSERT INTO tasks(id,owner_id,title,status,created_at) VALUES (?,?,'Riego','PENDING',now())",
            task, owner,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone,email_status)
               VALUES (?,?,?,now(),'UTC',?)""", reminder, task, owner, status,
        )
        if (state != null) {
            val leased = state == "RESERVED" || state == "SENDING"
            db.update(
                """INSERT INTO notification_delivery(reminder_id,task_id,due_at,next_attempt_at,state,attempts,token,lease_until)
                   VALUES (?,?,now(),now(),?,?,CASE WHEN ? THEN gen_random_uuid() END,CASE WHEN ? THEN now() END)""",
                reminder, task, state, attempts, leased, leased,
            )
        }
        return reminder
    }
}
