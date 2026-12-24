package com.danidev.taskflow.transport.telemetry

import io.opentelemetry.api.logs.Logger
import io.opentelemetry.api.logs.Severity
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.StatusCode
import io.opentelemetry.api.trace.TraceFlags
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.api.trace.Tracer
import io.opentelemetry.context.Context
import io.opentelemetry.context.ContextKey

/** Only operation names and categorical outcomes cross this boundary. Never record request bodies or exceptions. */
class Telemetry internal constructor(
    private val tracer: Tracer?,
    private val logger: Logger?,
    private val shutdown: () -> Unit = {},
) : AutoCloseable {
    private class Outcome(var value: String? = null)

    fun <T> span(name: String, kind: SpanKind, action: () -> T): T =
        observe(name, kind, Context.current(), action)

    // An explicit parent is a handoff, including when its value is missing or malformed.
    fun <T> span(name: String, kind: SpanKind, parent: String?, action: () -> T): T =
        observe(name, kind, remote(parent), action)

    private fun <T> observe(name: String, kind: SpanKind, parent: Context, action: () -> T): T {
        if (tracer == null) return Context.root().makeCurrent().use { action() }
        val span = tracer.spanBuilder(name).setParent(parent).setSpanKind(kind).startSpan()
        val outcome = Outcome()
        val context = parent.with(span).with(decision, outcome)
        context.makeCurrent().use {
            var succeeded = false
            try {
                val response = action()
                succeeded = true
                return response
            } finally {
                try {
                    if (span.isRecording) finish(span, name, outcome.value, succeeded)
                } finally {
                    span.end()
                }
            }
        }
    }

    private fun finish(span: Span, name: String, outcome: String?, succeeded: Boolean) {
        val result = outcome ?: if (succeeded) "ok" else "error"
        val severity = when {
            !succeeded || result in failures -> Severity.ERROR
            result in warnings -> Severity.WARN
            else -> Severity.INFO
        }
        span.setAttribute(RESULT, result)
        if (severity == Severity.ERROR) span.setStatus(StatusCode.ERROR)
        logger?.logRecordBuilder()?.setSeverity(severity)?.setSeverityText(severity.name)
            ?.setBody(name)?.setAttribute(RESULT, result)?.setContext(Context.current())?.emit()
    }

    override fun close() = shutdown()

    companion object {
        val disabled = Telemetry(null, null)
        private const val RESULT = "taskflow.result"
        private val decision = ContextKey.named<Outcome>("taskflow.outcome")
        private val failures = setOf("failed", "returned", "exhausted", "interrupted", "invalid", "rejected", "unknown", "server_error")
        private val warnings = setOf("retry", "retryable", "unavailable", "client_error", "stale")
        private val results = failures + warnings + setOf(
            "ok", "redirect", "confirmed", "ack", "ready", "defer", "stop", "accepted", "sent", "skipped", "deferred",
        )
        private val traceParent = Regex("00-([0-9a-f]{32})-([0-9a-f]{16})-(0[0-3])")

        fun result(value: String) {
            Context.current().get(decision)?.value = if (value in results) value else "unknown"
        }

        fun currentParent(): String? {
            if (Context.current().get(decision) == null) return null
            val span = Span.current().spanContext
            if (!span.isValid) return null
            // Emit only the sampled bit so v00 consumers can continue a root created by a newer SDK.
            val flags = if (span.isSampled) "01" else "00"
            return "00-${span.traceId}-${span.spanId}-$flags"
        }

        private fun remote(value: String?): Context {
            if (value?.length != 55) return Context.root()
            val (trace, id, flags) = traceParent.matchEntire(value)?.destructured ?: return Context.root()
            val parent = SpanContext.createFromRemoteParent(
                trace, id, TraceFlags.fromHex(flags, 0), TraceState.getDefault(),
            )
            return if (parent.isValid) Context.root().with(Span.wrap(parent)) else Context.root()
        }
    }
}
