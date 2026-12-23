package com.danidev.taskflow.auth.infrastructure

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.beans.factory.annotation.Value
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.scheduling.annotation.EnableAsync
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import org.springframework.core.annotation.Order
import java.security.MessageDigest
import java.util.HexFormat
import io.micrometer.core.instrument.MeterRegistry

@Component
@EnableAsync
@EnableScheduling
@Order(-150)
class OperationalSecurity(
    private val db: JdbcTemplate,
    private val metrics: MeterRegistry,
    @Value("\${taskflow.auth.limit:30}") private val limit: Int,
) : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest) =
        request.method != "POST" || !request.servletPath.startsWith("/api/auth/")

    override fun doFilterInternal(req: HttpServletRequest, res: HttpServletResponse, chain: FilterChain) {
        if (req.getHeader("X-TaskFlow-Web") != null && req.getHeader("Sec-Fetch-Site") == "cross-site") {
            res.sendError(403)
            return
        }
        val key = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(req.remoteAddr.toByteArray()))
        val count = db.queryForObject("""INSERT INTO auth_limits VALUES (?,1,now()+interval '1 minute')
            ON CONFLICT (bucket) DO UPDATE SET
            attempts=CASE WHEN auth_limits.expires_at<=now() THEN 1 ELSE auth_limits.attempts+1 END,
            expires_at=CASE WHEN auth_limits.expires_at<=now() THEN excluded.expires_at ELSE auth_limits.expires_at END
            RETURNING attempts""", Int::class.java, key) ?: 0
        if (count > limit) {
            metrics.counter("taskflow.auth.throttled").increment()
            res.setHeader("Retry-After", "60")
            res.status = 429
            return
        }
        chain.doFilter(req, res)
        if (req.servletPath == "/api/auth/login") {
            val event = if (res.status == 200) "LOGIN_OK" else "LOGIN_DENIED"
            db.update("INSERT INTO security_audit(event) VALUES (?)", event)
            metrics.counter("taskflow.auth.login", "result", event).increment()
        }
    }

    @Scheduled(fixedDelayString = "\${taskflow.cleanup.ms:3600000}")
    fun cleanup() {
        db.update("DELETE FROM refresh_sessions WHERE expires_at <= now()")
        db.update("DELETE FROM account_codes WHERE expires_at <= now()")
        db.update("DELETE FROM auth_limits WHERE expires_at <= now()")
        db.update("DELETE FROM security_audit WHERE occurred_at < now() - interval '90 days'")
    }
}
