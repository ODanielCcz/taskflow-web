package com.danidev.taskflow.integration

import com.danidev.taskflow.notification.application.DispatchReminders
import com.danidev.taskflow.notification.application.ScheduleNotifications
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.*
import org.junit.jupiter.api.AfterEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.jdbc.core.JdbcTemplate
import java.time.Clock
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

@SpringBootTest
abstract class NotificationFixture {
    @Autowired protected lateinit var db: JdbcTemplate
    @Autowired protected lateinit var consumer: ScheduleNotifications
    @Autowired protected lateinit var queue: DeliveryQueue
    @Autowired protected lateinit var metrics: DeliveryMetrics
    protected val task = UUID.randomUUID()
    protected val reminder = UUID.randomUUID()
    protected val calls = AtomicInteger()
    protected var response = MailOutcome.ACCEPTED
    protected var permission: Authorization = Authorization.Ready("ana@example.org", "Privada")
    protected val current = CurrentReminder { if (it.id == reminder) permission else Authorization.Defer }
    protected val dueAt = Instant.now().minusSeconds(60)
    protected val scheduled = message(ReminderScheduled(task, reminder, dueAt), 1)

    protected fun message(event: TaskEvent, sequence: Long) = TaskMessage(UUID.randomUUID(), Instant.now(), event, 1, sequence)

    protected fun worker() = DispatchReminders(
        queue, current, { _, _, _ -> calls.incrementAndGet(); response }, metrics, Clock.systemUTC(),
    )

    @AfterEach
    fun cleanIsolatedDatabase() {
        db.execute("TRUNCATE notification_inbox, notification_delivery, notification_receipt_outbox")
    }

    protected fun state() = db.queryForList(
        "SELECT state FROM notification_delivery WHERE reminder_id=?", String::class.java, reminder,
    ).singleOrNull()

    protected fun receipt() = db.queryForList(
        "SELECT result FROM notification_receipt_outbox WHERE reminder_id=?", String::class.java, reminder,
    ).singleOrNull()
}
