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
        repeat(500) {
            val item = queue.claim() ?: return
            when (val start = queue.begin(item, current)) {
                is StartDelivery.Withheld -> metrics.result(start.result)
                is StartDelivery.Ready -> {
                    metrics.result(deliver(item, start.content))
                    if (--remaining == 0) return
                }
            }
        }
    }

    private fun deliver(item: Reservation, content: ReminderContent): DeliveryState {
        val start = System.nanoTime()
        val result = try {
            mailer.send(item.id, content.address, content.title)
        } catch (_: RuntimeException) {
            // A provider may throw after acceptance. Retrying could send a duplicate.
            MailOutcome.UNKNOWN
        }
        metrics.duration(result, System.nanoTime() - start)
        val decision = when (result) {
            MailOutcome.ACCEPTED -> DeliveryDecision.SENT
            MailOutcome.REJECTED -> DeliveryDecision.FAILED
            MailOutcome.UNKNOWN -> DeliveryDecision.UNKNOWN
            MailOutcome.RETRYABLE -> item.afterTransientFailure(clock.instant())
        }
        return if (queue.finish(item, decision)) decision.state else DeliveryState.STALE
    }
}
