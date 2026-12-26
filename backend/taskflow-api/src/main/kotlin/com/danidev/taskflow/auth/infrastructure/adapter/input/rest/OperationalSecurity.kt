package com.danidev.taskflow.auth.infrastructure.adapter.input.rest

import com.danidev.taskflow.shared.application.AccessAttempts
import io.micrometer.core.instrument.MeterRegistry
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.core.annotation.Order
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.security.MessageDigest
import java.util.HexFormat
import java.util.UUID

@Component
@Order(-150)
class OperationalSecurity(
    private val attempts: AccessAttempts,
    private val metrics: MeterRegistry,
) : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest) =
        request.method != "POST" || !request.servletPath.startsWith("/api/auth/")

    override fun doFilterInternal(req: HttpServletRequest, res: HttpServletResponse, chain: FilterChain) {
        // The filter also answers before Spring Security on throttled and refused requests.
        res.setHeader("Cache-Control", "no-store")
        res.addHeader("Vary", "Sec-Fetch-Site, X-TaskFlow-Web")
        val site = req.getHeader("Sec-Fetch-Site")
        if (req.getHeader("X-TaskFlow-Web") != null && site != null && site != "same-origin") {
            res.status = HttpServletResponse.SC_FORBIDDEN
            return
        }
        val key = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(req.remoteAddr.toByteArray()))
        if (!attempts.allowAuthentication(key)) {
            metrics.counter("taskflow.auth.throttled").increment()
            res.setHeader("Retry-After", "60")
            res.status = 429
            return
        }
        chain.doFilter(req, res)
        if (req.servletPath == "/api/auth/login") {
            val event = attempts.recordLogin(req.getAttribute("loginActor") as? UUID, res.status == 200)
            metrics.counter("taskflow.auth.login", "result", event.name).increment()
        }
    }
}
