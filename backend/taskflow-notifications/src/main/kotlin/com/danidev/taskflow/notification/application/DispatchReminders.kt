package com.danidev.taskflow.notification.application

import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.DeliveryDecision
import com.danidev.taskflow.notification.domain.DeliveryState
import com.danidev.taskflow.notification.domain.Reservation
import java.time.Clock

class DispatchReminders(
    private val queue: DeliveryQueue,
    private val current: CurrentReminder,
    private val mailer: ReminderMailer,
    private val metrics: DeliveryMetrics,
    private val clock: Clock,
) {
    fun execute() {
        queue.recover().forEach { (state, count) -> metrics.result(state, count) }
        // Opt-in checks must not exhaust the SMTP budget for other users.
        var remaining = 50
        var unavailable = 0
        repeat(500) {
            val (item, parent) = queue.claim() ?: return
            val state = metrics.observe(parent) {
                // No transaction or database lock is held while calling the API or SMTP.
                val permission = current.authorize(item)
                unavailable = if (permission == Authorization.Unavailable) unavailable + 1 else 0
                when (permission) {
                    Authorization.Stop -> queue.withhold(item, DeliveryHold.STOP)
                    Authorization.Unavailable -> queue.withhold(item, DeliveryHold.UNAVAILABLE)
                    Authorization.Defer -> {
                        // Initial consent can still arrive. A previous SMTP attempt must not resume after revocation.
                        val decision = if (item.attempt == 1) DeliveryHold.WAIT_FOR_PERMISSION else DeliveryHold.PERMISSION_WITHDRAWN
                        queue.withhold(item, decision)
                    }
                    is Authorization.Ready -> if (queue.begin(item)) {
                        remaining--
                        deliver(item, permission)
                    } else DeliveryState.STALE
                }
            }
            metrics.result(state)
            if (remaining == 0 || unavailable >= 3) return
        }
    }

    private fun deliver(item: Reservation, content: Authorization.Ready): DeliveryState {
        val start = System.nanoTime()
        val result = try {
            mailer.send(item.id, content.address, content.title)
        } catch (_: RuntimeException) {
            // A provider may throw after acceptance. Retrying could send a duplicate.
            MailOutcome.UNKNOWN
        }
        val smtpAcceptedAt = if (result == MailOutcome.ACCEPTED) clock.instant() else null
        metrics.duration(result, System.nanoTime() - start)
        val decision = when (result) {
            MailOutcome.ACCEPTED -> DeliveryDecision.SENT
            MailOutcome.REJECTED -> DeliveryDecision.FAILED
            MailOutcome.UNKNOWN -> DeliveryDecision.UNKNOWN
            MailOutcome.RETRYABLE -> item.afterTransientFailure(clock.instant())
        }
        return if (queue.finish(item, decision, smtpAcceptedAt)) decision.state else DeliveryState.STALE
    }
}
