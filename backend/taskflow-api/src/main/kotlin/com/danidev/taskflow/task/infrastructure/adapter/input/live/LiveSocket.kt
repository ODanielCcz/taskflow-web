package com.danidev.taskflow.task.infrastructure.adapter.input.live

import com.danidev.taskflow.task.application.LiveChanges
import com.danidev.taskflow.task.application.LiveSignal
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.security.oauth2.jwt.JwtException
import org.springframework.web.socket.CloseStatus
import org.springframework.web.socket.TextMessage
import org.springframework.web.socket.WebSocketSession
import org.springframework.web.socket.handler.TextWebSocketHandler
import java.io.IOException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private val unauthorized = CloseStatus(4401, "Authentication required")
private val retry = CloseStatus(1013, "Reconnect")
private val pulseInterval = Duration.ofSeconds(20)
private const val PEER = "taskflow.live"

class LiveSocket(
    private val changes: LiveChanges,
    private val decoder: JwtDecoder,
    private val clock: Clock,
) : TextWebSocketHandler() {
    private val pendingAuth = Semaphore(64)

    override fun afterConnectionEstablished(session: WebSocketSession) {
        session.textMessageSizeLimit = 2048
        if (!pendingAuth.tryAcquire()) return session.close(retry)
        val peer = Peer()
        session.attributes[PEER] = peer
        // One writer per socket. A blocked or slow browser can never stall PostgreSQL.
        Thread.startVirtualThread {
            try {
                session.close(serve(session, peer))
            } catch (_: JwtException) {
                if (session.isOpen) session.close(unauthorized)
            } catch (_: IOException) {
                if (session.isOpen) session.close(CloseStatus.SERVER_ERROR)
            } catch (exception: Exception) {
                System.getLogger(javaClass.name).log(
                    System.Logger.Level.WARNING, "Live connection interrupted ({0}).", exception.javaClass.simpleName,
                )
                if (session.isOpen) session.close(retry)
            }
        }
    }

    override fun handleTextMessage(session: WebSocketSession, message: TextMessage) {
        val peer = session.attributes[PEER] as? Peer ?: return
        if (!peer.authenticate(message.payload)) session.close(CloseStatus.POLICY_VIOLATION)
    }

    override fun afterConnectionClosed(session: WebSocketSession, status: CloseStatus) {
        (session.attributes.remove(PEER) as? Peer)?.stop()
    }

    private fun serve(session: WebSocketSession, peer: Peer): CloseStatus {
        val token: String
        val jwt = try {
            token = peer.credential.poll(8, TimeUnit.SECONDS) ?: return unauthorized
            if (!session.isOpen) return CloseStatus.NORMAL
            if (token.isBlank()) return unauthorized
            decoder.decode(token)
        } finally {
            pendingAuth.release()
        }
        val expires = jwt.expiresAt ?: return unauthorized
        if (!clock.instant().isBefore(expires)) return unauthorized
        val subscription = changes.watch(UUID.fromString(jwt.subject), peer::offer) ?: return retry
        subscription.use {
            // Credential revocation may have committed between validation and LISTEN.
            decoder.decode(token)
            if (!clock.instant().isBefore(expires)) return unauthorized
            session.sendMessage(TextMessage("ready"))
            return send(session, peer, expires)
        }
    }

    private fun send(session: WebSocketSession, peer: Peer, expires: Instant): CloseStatus {
        while (session.isOpen) {
            val remaining = Duration.between(clock.instant(), expires)
            if (remaining <= Duration.ZERO) return unauthorized
            val waitNanos = minOf(remaining, pulseInterval).toNanos()
            val next = peer.pending.poll(waitNanos, TimeUnit.NANOSECONDS)
            if (!clock.instant().isBefore(expires)) return unauthorized
            val message = when (next) {
                LiveSignal.SESSIONS -> return unauthorized
                LiveSignal.DISCONNECTED -> return retry
                // If expiry set the timeout, recheck the clock even when the wait ended just before it.
                null -> if (remaining > pulseInterval) "pulse" else continue
                else -> next.name.lowercase()
            }
            session.sendMessage(TextMessage(message))
        }
        return CloseStatus.NORMAL
    }

    private class Peer {
        private val started = AtomicBoolean()
        val credential = ArrayBlockingQueue<String>(1)
        val pending = ArrayBlockingQueue<LiveSignal>(32)

        fun authenticate(token: String) = started.compareAndSet(false, true) && credential.offer(token)

        fun offer(signal: LiveSignal) {
            if (signal == LiveSignal.SESSIONS || signal == LiveSignal.DISCONNECTED) pending.clear()
            if (!pending.offer(signal)) stop()
        }

        fun stop() {
            credential.offer("")
            pending.clear()
            pending.offer(LiveSignal.DISCONNECTED)
        }
    }
}
