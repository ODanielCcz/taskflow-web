package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.task.application.PublishTaskEvents
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import java.time.Clock
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

@SpringBootTest(properties = [
    "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///delivery_store",
    "taskflow.events.enabled=false", "taskflow.reminders.enabled=false",
    "taskflow.metrics.queue-delay=100",
])
abstract class NotificationFixture {
    @Autowired protected lateinit var db: JdbcTemplate
    @Autowired protected lateinit var publisher: PublishTaskEvents
    @Autowired protected lateinit var queue: DeliveryQueue
    @Autowired protected lateinit var current: CurrentReminder
    @Autowired protected lateinit var metrics: DeliveryMetrics
    protected val owner = UUID.randomUUID()
    protected val task = UUID.randomUUID()
    protected val reminder = UUID.randomUUID()
    protected val calls = AtomicInteger()
    protected var response = MailOutcome.ACCEPTED

    protected fun worker() = DispatchReminders(
        queue, current, { _, _, _ -> calls.incrementAndGet(); response }, metrics, Clock.systemUTC(),
    )

    @BeforeEach
    fun create() {
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',true,now())""", owner, "$owner@example.org",
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", owner)
        db.update(
            "INSERT INTO tasks(id,owner_id,title,status,created_at) VALUES (?,?,'Privada','PENDING',now())",
            task, owner,
        )
        db.update(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
               VALUES (?,?,?,now()-interval '1 minute','UTC')""", reminder, task, owner,
        )
    }

    @AfterEach
    fun cleanIsolatedDatabase() {
        db.execute("TRUNCATE notification_inbox, notification_delivery, task_event_outbox, users CASCADE")
    }

    protected fun state() = db.queryForObject(
        "SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, reminder,
    )
}
