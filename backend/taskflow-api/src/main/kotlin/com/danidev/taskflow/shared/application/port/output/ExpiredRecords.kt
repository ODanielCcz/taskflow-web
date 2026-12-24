package com.danidev.taskflow.shared.application.port.output

/** Each module owns the retention rules and SQL for its records. */
fun interface ExpiredRecords {
    fun purgeExpired()
}
