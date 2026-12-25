package com.danidev.taskflow.task.infrastructure.adapter.input.live

import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.server.ServerHttpRequest
import org.springframework.http.server.ServerHttpResponse
import org.springframework.web.socket.WebSocketHandler
import org.springframework.web.socket.server.HandshakeInterceptor

/** Browsers send the origin of the page. No credentials, filters or channel names in the URL. */
class LiveHandshake : HandshakeInterceptor {
    override fun beforeHandshake(
        request: ServerHttpRequest,
        response: ServerHttpResponse,
        wsHandler: WebSocketHandler,
        attributes: MutableMap<String, Any>,
    ): Boolean {
        val uri = request.uri
        val expected = uri.scheme + "://" + uri.rawAuthority
        if (uri.rawQuery != null || request.headers[HttpHeaders.ORIGIN]?.singleOrNull() != expected) {
            response.setStatusCode(HttpStatus.FORBIDDEN)
            return false
        }
        return true
    }

    override fun afterHandshake(
        request: ServerHttpRequest,
        response: ServerHttpResponse,
        wsHandler: WebSocketHandler,
        exception: Exception?,
    ) = Unit
}
