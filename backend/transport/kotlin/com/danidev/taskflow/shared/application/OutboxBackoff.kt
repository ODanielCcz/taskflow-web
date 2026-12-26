package com.danidev.taskflow.shared.application

import java.time.Duration
import java.util.UUID

/** Retry budgets belong to each publisher. Both reuse the same bounded delay between attempts. */
object OutboxBackoff {
    private val ceilings = listOf(5, 30, 120, 600)

    fun delay(attempt: Int, token: UUID): Duration {
        require(attempt > 0)
        val maximumMs = ceilings[(attempt - 1).coerceAtMost(ceilings.lastIndex)] * 1_000
        // A fresh, random lease token spreads retries over the last 10% of the interval.
        val jitterMs = Math.floorMod(token.hashCode(), maximumMs / 10 + 1)
        return Duration.ofMillis((maximumMs - jitterMs).toLong())
    }
}
