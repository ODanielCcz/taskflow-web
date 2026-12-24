package com.danidev.taskflow.shared.domain

import java.time.ZoneId

// Legacy System V names are available on the JVM but cannot be used for civil time in PostgreSQL.
private val ianaNames = ZoneId.getAvailableZoneIds().filterNotTo(hashSetOf()) { it.startsWith("SystemV/") }

fun isIanaZone(name: String): Boolean = name in ianaNames
