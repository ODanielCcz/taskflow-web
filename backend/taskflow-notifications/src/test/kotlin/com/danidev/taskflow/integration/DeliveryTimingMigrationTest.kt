package com.danidev.taskflow.integration

import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.dao.DataIntegrityViolationException

class DeliveryTimingMigrationTest : NotificationFixture() {
    @Test
    fun `upgrading preserves sent deliveries without inventing an SMTP time and rejects timestamps on other states`() {
        // Reuse the fixture PostgreSQL instance, with an independent migration history.
        fun migrate(target: String) = Flyway.configure().dataSource(requireNotNull(db.dataSource))
            .schemas("timing_upgrade").target(target).load().migrate()
        migrate("3")
        db.update(
            """INSERT INTO timing_upgrade.notification_delivery(reminder_id,task_id,due_at,next_attempt_at,state,attempts)
               VALUES (?,?,now()-interval '2 minutes',now(),'SENT',1)""", reminder, task,
        )
        assertEquals(1, migrate("4").migrationsExecuted)
        val row = db.queryForMap(
            """SELECT state, smtp_accepted_at, permission_deferred FROM timing_upgrade.notification_delivery
               WHERE reminder_id=?""", reminder,
        )
        assertEquals("SENT", row["state"])
        assertNull(row["smtp_accepted_at"])
        assertEquals(false, row["permission_deferred"])
        assertThrows<DataIntegrityViolationException> {
            db.update(
                """INSERT INTO timing_upgrade.notification_delivery(reminder_id,task_id,due_at,next_attempt_at,state,smtp_accepted_at)
                   VALUES (gen_random_uuid(),?,now(),now(),'UNKNOWN',now())""", task,
            )
        }
    }
}
