package com.danidev.taskflow.shared.application

import com.danidev.taskflow.shared.application.port.output.ExpiredRecords

class PurgeExpiredRecords(private val stores: List<ExpiredRecords>) {
    fun execute() = stores.forEach { it.purgeExpired() }
}
