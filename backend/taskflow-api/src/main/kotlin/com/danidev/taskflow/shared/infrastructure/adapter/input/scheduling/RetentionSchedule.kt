package com.danidev.taskflow.shared.infrastructure.adapter.input.scheduling

import com.danidev.taskflow.shared.application.PurgeExpiredRecords
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component

@Component
class RetentionSchedule(private val purge: PurgeExpiredRecords) {
    @Scheduled(fixedDelayString = "\${taskflow.cleanup.ms:3600000}")
    fun cleanup() = purge.execute()
}
