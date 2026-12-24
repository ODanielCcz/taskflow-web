package com.danidev.taskflow.shared.domain

private const val HOST_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
private val address = Regex(
    """(?=.{1,64}@)[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@$HOST_LABEL(?:\.$HOST_LABEL)+"""
)

fun normalizedEmail(raw: String): String? =
    raw.trim().lowercase().takeIf { it.length <= 254 && address.matches(it) }
