package com.danidev.taskflow.infrastructure

import org.springframework.web.servlet.HandlerMapping
import com.danidev.taskflow.transport.telemetry.Telemetry
import io.opentelemetry.api.trace.Span
import io.opentelemetry.api.trace.SpanKind
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.core.annotation.Order
import org.springframework.web.filter.OncePerRequestFilter

// Run before rate limiting and Spring Security, so rejected calls remain visible.
@Order(-160)
internal class HttpTelemetryFilter(
    private val telemetry: Telemetry,
    private val trusted: (HttpServletRequest) -> Boolean,
) : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest) =
        !request.requestURI.startsWith("/api/") && !request.requestURI.startsWith("/internal/")

    override fun doFilterInternal(req: HttpServletRequest, res: HttpServletResponse, chain: FilterChain) {
        val internal = req.requestURI.startsWith("/internal/") && trusted(req)
        val parent = if (internal) req.getHeaders("traceparent").asSequence().singleOrNull() else null
        telemetry.span(operation(req, internal), SpanKind.SERVER, parent) {
            val span = Span.current()
            if (span.isRecording && span.spanContext.isSampled) res.setHeader("X-Trace-Id", span.spanContext.traceId)
            chain.doFilter(req, res)
            if (span.isRecording) recordHttp(span, req, res.status)
            Telemetry.result(when {
                res.status >= 500 -> "server_error"
                res.status >= 400 -> "client_error"
                res.status >= 300 -> "redirect"
                else -> "ok"
            })
        }
    }

    private fun recordHttp(span: Span, request: HttpServletRequest, status: Int) {
        span.setAttribute("http.response.status_code", status.toLong())
        span.setAttribute("http.request.method", request.method.takeIf { it in methods } ?: "_OTHER")
        // Spring's mapped template is available after dispatch. Never fall back to the incoming URI.
        val pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE) as? String
        if (pattern != null && template.matches(pattern)) span.setAttribute("http.route", pattern)
    }

    private fun operation(request: HttpServletRequest, internal: Boolean): String {
        val path = request.requestURI
        return when {
            internal && path.endsWith("/authorize") -> "taskflow.internal.authorize"
            internal -> "taskflow.internal.receipt"
            request.method == "PUT" && schedule.matches(path) -> "taskflow.reminders.schedule"
            request.method == "POST" && path == "/api/auth/login" -> "taskflow.auth.login"
            request.method == "POST" && path == "/api/auth/register" -> "taskflow.auth.register"
            else -> "taskflow.http.request"
        }
    }

    private companion object {
        val methods = setOf("GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD")
        val template = Regex("""/(?:api|internal/v1)(?:/(?:[a-z-]+|\{[a-z]+}))+""")
        val schedule = Regex("/api/tasks/[0-9a-fA-F-]{36}/reminder")
    }
}
