package com.danidev.taskflow.delivery.infrastructure.configuration

import jakarta.servlet.DispatcherType
import jakarta.servlet.http.HttpServletRequest
import java.security.MessageDigest

internal class ServiceKey(secret: String) {
    private companion object {
        const val UUID_PATH = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}"
        val route = Regex("/internal/v1/reminders/$UUID_PATH/(authorize|receipt)")
    }

    init {
        require(secret.length >= 32 && secret.all { it.code in 33..126 }) {
            "TASKFLOW_SERVICE_KEY requires at least 32 visible ASCII characters"
        }
    }

    private val expected = secret.toByteArray(Charsets.US_ASCII)

    fun matches(candidate: String) = MessageDigest.isEqual(expected, candidate.toByteArray(Charsets.UTF_8))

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
