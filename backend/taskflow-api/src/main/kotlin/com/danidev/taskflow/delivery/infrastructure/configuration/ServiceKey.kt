package com.danidev.taskflow.delivery.infrastructure.configuration

import jakarta.servlet.DispatcherType
import jakarta.servlet.http.HttpServletRequest
import java.security.MessageDigest

internal class ServiceKey(secret: String, previous: String? = null) {
    private companion object {
        const val UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}"
        val route = Regex("/internal/v1/reminders/$UUID_PATH/(authorize|receipt)")
    }

    private val current = configured(secret)
    private val fallback = previous?.let(::configured)?.also {
        require(!MessageDigest.isEqual(current, it)) { "The previous service key must differ from the current key" }
    } ?: current

    private fun configured(value: String): ByteArray {
        require(value.length >= 32 && value.all { it.code in 33..126 }) {
            "Service keys require at least 32 visible ASCII characters"
        }
        return digest(value)
    }

    private fun digest(value: String) = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))

    fun matches(candidate: String): Boolean {
        val supplied = digest(candidate)
        // Check both fixed-length digests even when the first one matches.
        return MessageDigest.isEqual(current, supplied) or MessageDigest.isEqual(fallback, supplied)
    }

    fun authorizes(request: HttpServletRequest): Boolean {
        if (request.dispatcherType != DispatcherType.REQUEST || request.getHeader("Authorization") != null) return false
        // Match the raw URI too. Encoded aliases must not widen this filter chain's scope.
        val action = route.matchEntire(request.requestURI)?.groupValues?.get(1) ?: return false
        if (request.method != (if (action == "authorize") "POST" else "PUT")) return false
        val keys = request.getHeaders("X-TaskFlow-Service-Key")
        if (!keys.hasMoreElements()) return false
        val candidate = keys.nextElement()
        return !keys.hasMoreElements() && matches(candidate)
    }
}
