package com.danidev.taskflow.task.integration

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.core.io.support.PathMatchingResourcePatternResolver
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
@Transactional
class TaskEventsTest {
    @Autowired private lateinit var db: JdbcTemplate
    private val owner = UUID.randomUUID()

    private fun migrate(version: Int) {
        val scripts = PathMatchingResourcePatternResolver()
            .getResources("classpath:db/migration/V${version}__*.sql")
        assertEquals(1, scripts.size, "Falta la migración V$version")
        db.execute(scripts.single().getContentAsString(Charsets.UTF_8))
    }

    private fun register() {
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',now())""", owner, "$owner@example.org",
        )
    }

    private fun schedule(status: String?, minutes: Int): UUID {
        val task = UUID.randomUUID()
        val reminder = UUID.randomUUID()
        db.update(
            """INSERT INTO tasks(id,owner_id,title,status,created_at,due_date)
               VALUES (?,?,'Riego','PENDING',now(),current_date+1)""", task, owner,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone,email_status)
               VALUES (?,?,?,now()+? * interval '1 minute','UTC',?)""", reminder, task, owner, minutes, status,
        )
        return reminder
    }

    @Test
    fun `V11 recovers pending deliveries but never resubmits claimed failed sent or obsolete V10 mail`() {
        db.execute("CREATE SCHEMA old_reminders")
        db.execute("SET LOCAL search_path TO old_reminders")
        for (version in 1..10) migrate(version)
        register()
        val recent = schedule(null, -1)
        val future = schedule(null, 120)
        schedule(null, -16)
        for (status in listOf("SENT", "CLAIMED", "FAILED")) schedule(status, -2)
        migrate(11)
        assertEquals(
            listOf(recent, future),
            db.queryForList("SELECT reminder_id FROM task_event_outbox WHERE kind='REMINDER_SCHEDULED' ORDER BY due_at", UUID::class.java),
        )
        assertEquals(6, db.queryForObject("SELECT count(*) FROM task_reminders", Int::class.java))
    }

    @Test
    fun `automatic date changes retire the old identity and deleting the task retires its replacement`() {
        register()
        val first = schedule(null, 90)
        val task = db.queryForObject("SELECT task_id FROM task_reminders WHERE id=?", UUID::class.java, first)!!
        db.update("UPDATE tasks SET due_date=due_date+1 WHERE id=?", task)
        val second = db.queryForObject("SELECT id FROM task_reminders WHERE task_id=?", UUID::class.java, task)!!
        assertNotEquals(first, second)
        db.update("UPDATE task_reminders SET email_status='CLAIMED' WHERE id=?", second)
        db.update("UPDATE tasks SET deleted_at=now() WHERE id=?", task)
        val events = db.query(
            "SELECT kind, reminder_id FROM task_event_outbox WHERE task_id=? ORDER BY id",
            { r, _ -> r.getString(1) to r.getObject(2, UUID::class.java) }, task,
        )
        assertEquals(listOf(
            "REMINDER_SCHEDULED" to first, "REMINDER_CANCELLED" to first,
            "REMINDER_SCHEDULED" to second, "REMINDER_CANCELLED" to second,
        ), events)
    }
}
