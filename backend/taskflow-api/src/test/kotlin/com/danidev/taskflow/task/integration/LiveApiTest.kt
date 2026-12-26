package com.danidev.taskflow.task.integration

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.security.oauth2.jose.jws.MacAlgorithm
import org.springframework.security.oauth2.jwt.*
import org.springframework.transaction.support.TransactionTemplate
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.WebSocket
import java.net.http.WebSocketHandshakeException
import java.nio.ByteBuffer
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CompletionStage
import java.util.concurrent.ExecutionException
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit.NANOSECONDS
import java.util.concurrent.TimeUnit.SECONDS
import javax.crypto.spec.SecretKeySpec

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
class LiveApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var transactions: TransactionTemplate
    private val http = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val origin get() = "http://127.0.0.1:$port"

    private inner class Live(source: String? = origin, query: String = "") : WebSocket.Listener, AutoCloseable {
        private val events = LinkedBlockingQueue<Any>()
        private val fragments = StringBuilder()
        private val socket = http.newWebSocketBuilder()
            .apply { if (source != null) header("Origin", source) }
            .buildAsync(URI.create("ws://127.0.0.1:$port/api/live$query"), this).get(5, SECONDS)

        override fun onText(ws: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
            fragments.append(data)
            if (last) {
                events.add(fragments.toString())
                fragments.clear()
            }
            ws.request(1)
            return null
        }

        override fun onBinary(ws: WebSocket, data: ByteBuffer, last: Boolean): CompletionStage<*>? {
            events.add(AssertionError("Unexpected binary frame"))
            ws.request(1)
            return null
        }

        override fun onClose(ws: WebSocket, status: Int, reason: String): CompletionStage<*>? {
            events.add(status)
            return null
        }

        override fun onError(ws: WebSocket, error: Throwable) {
            events.add(error)
        }

        fun send(text: String) {
            socket.sendText(text, true).get(5, SECONDS)
        }

        fun expect(value: Any, allowProjects: Boolean = false) {
            val deadline = System.nanoTime() + SECONDS.toNanos(6)
            var next: Any?
            do {
                next = events.poll(deadline - System.nanoTime(), NANOSECONDS)
            } while (allowProjects && next == "projects")
            assertEquals(value, next)
        }

        fun expectRejected() {
            val next = events.poll(5, SECONDS)
            assertTrue(next is Int && next != 1000, "Expected WebSocket rejection, got $next")
        }

        override fun close() = socket.abort()
    }

    private inner class Person {
        private val email = "${UUID.randomUUID()}@example.org"
        private val password = UUID.randomUUID().toString()
        val token = taskBearer(port, email, password)
        val id by lazy { call("GET", "users/me", 200).path("id").asString() }

        fun call(method: String, path: String, status: Int, body: String? = null): JsonNode {
            val request = HttpRequest.newBuilder(URI.create("$origin/api/$path"))
                .header("Content-Type", "application/json")
            if (path != "auth/login") request.header("Authorization", "Bearer $token")
            val data = body?.let(HttpRequest.BodyPublishers::ofString) ?: HttpRequest.BodyPublishers.noBody()
            val response = http.send(request.method(method, data).build(), HttpResponse.BodyHandlers.ofString())
            assertEquals(status, response.statusCode(), "$method $path")
            return json.readTree(response.body().ifEmpty { "null" })
        }

        fun onAnotherDevice(check: (Live) -> Unit) {
            val credentials = """{"email":"$email","password":"$password"}"""
            val second = call("POST", "auth/login", 200, credentials).path("accessToken").asString()
            assertNotEquals(token, second)
            Live().use {
                it.send(second)
                it.expect("ready")
                check(it)
            }
        }

        fun post(path: String, body: String) = call("POST", path, 201, body).path("id").asString()
        fun project(name: String) = post("projects", """{"name":"$name"}""")

        fun share(project: String, guest: Person) {
            db.update("UPDATE users SET verified=true WHERE id=?", UUID.fromString(guest.id))
            val invitation = post(
                "projects/$project/invitations", """{"email":"${guest.email}","role":"VIEWER"}""",
            )
            guest.call("POST", "invitations/$invitation/accept", 204)
        }
    }

    @Test
    fun `a same origin socket authenticates with one access token and rejects further messages`() {
        val token = taskBearer(port)
        Live().use {
            it.send(token)
            it.expect("ready")
            it.send("tasks")
            it.expectRejected()
        }
    }

    @Test
    fun `the upgrade requires an exact origin and rejects query parameters`() {
        fun rejected(source: String?, query: String = "") {
            val error = assertThrows<ExecutionException> { Live(source, query).use { } }
            val handshake = assertInstanceOf(WebSocketHandshakeException::class.java, error.cause)
            assertTrue(handshake.response.statusCode() in 400..499)
        }
        rejected(null)
        rejected("http://localhost:$port")
        rejected("http://127.0.0.1:1")
        rejected("https://127.0.0.1:$port")
        rejected(origin, "?token=not-allowed")
    }

    // Same signing key as the test profile. An already expired JWT can still be within decoder clock skew.
    private fun signed(id: String, seconds: Long): String {
        val key = SecretKeySpec(ByteArray(32), "HmacSHA256")
        val algorithm = MacAlgorithm.HS256
        val encoder = NimbusJwtEncoder.withSecretKey(key).algorithm(algorithm).build()
        val now = Instant.now()
        val claims = JwtClaimsSet.builder().issuer("taskflow").subject(id).claim("ver", 0L)
            .issuedAt(now.minusSeconds(900)).expiresAt(now.plusSeconds(seconds)).build()
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(algorithm).build(), claims)).tokenValue
    }

    @Test
    fun `invalid prefixed and expired credentials close with 4401 without a greeting`() {
        val user = Person()
        for (credential in listOf("", "invalid", "Bearer ${user.token}", signed(user.id, -5))) {
            Live().use {
                it.send(credential)
                it.expect(4401)
            }
        }
    }

    @Test
    fun `an idle authenticated socket closes when the access token expires`() {
        val id = Person().id
        Live().use {
            it.send(signed(id, 3))
            it.expect("ready")
            it.expect(4401)
        }
    }

    @Test
    fun `revoking all sessions closes another device and prevents reconnecting with the old token`() {
        val user = Person()
        user.onAnotherDevice { live ->
            user.call("DELETE", "users/me/sessions", 204)
            live.expect(4401)
        }
        Live().use {
            it.send(user.token)
            it.expect(4401)
        }
    }

    @Test
    fun `only committed private changes reach another device and no details reach a stranger`() {
        val owner = Person()
        val stranger = Person()
        owner.onAnotherDevice { mine ->
            stranger.onAnotherDevice { other ->
                val task = owner.post("tasks", """{"title":"Privada","description":"Confidencial"}""")
                mine.expect("tasks")
                transactions.executeWithoutResult {
                    assertEquals(1, db.update("UPDATE tasks SET title='Rollback' WHERE id=?", UUID.fromString(task)))
                    it.setRollbackOnly()
                }
                // The next committed signal bounds the silence check without sleeping.
                owner.project("Propio")
                mine.expect("projects")
                stranger.project("Otro")
                other.expect("projects")
                stranger.post("tasks", """{"title":"Otra cuenta"}""")
                other.expect("tasks")
                owner.call("DELETE", "tasks/$task", 204)
                mine.expect("tasks")
            }
        }
    }

    @Test
    fun `moving a task signals both projects but subsequent subtasks and deletion reach only the new one`() {
        val owner = Person()
        val source = owner.project("Origen")
        val target = owner.project("Destino")
        val task = owner.post("tasks", """{"title":"Privada","plan":{"projectId":"$source"}}""")
        val previous = Person()
        val current = Person()
        previous.onAnotherDevice { before ->
            current.onAnotherDevice { after ->
                owner.share(source, previous)
                before.expect("access", allowProjects = true)
                owner.share(target, current)
                after.expect("access", allowProjects = true)
                owner.call("PUT", "tasks/$task/plan", 204, """{"projectId":"$target"}""")
                before.expect("tasks", allowProjects = true)
                after.expect("tasks", allowProjects = true)
                owner.post("tasks/$task/subtasks", """{"title":"Subtarea confidencial"}""")
                after.expect("tasks")
                owner.call("DELETE", "tasks/$task", 204)
                after.expect("tasks")
                val update = """{"name":"Nuevo nombre","color":"#64748B","icon":"book","archived":false}"""
                owner.call("PUT", "projects/$source", 204, update)
                before.expect("projects")
            }
        }
    }

    @Test
    fun `the same socket and task details follow role changes removal and renewed access`() {
        val owner = Person()
        val project = owner.project("Compartido")
        val task = owner.post("tasks", """{"title":"Inicial","plan":{"projectId":"$project"}}""")
        val guest = Person()
        val member = "projects/$project/members/${guest.id}"
        fun checkDetails(title: String, version: Int, editable: Boolean) {
            val current = guest.call("GET", "tasks/$task/plan", 200).path("task")
            assertEquals(title, current.path("title").asString())
            assertEquals(version, current.path("version").asInt())
            assertTrue(current.path("editable").isBoolean)
            assertEquals(editable, current.path("editable").asBoolean())
            for (item in listOf(current, guest.call("GET", "tasks/$task", 200), guest.call("GET", "tasks", 200).single())) {
                val permissions = item.path("capabilities")
                assertTrue(permissions.path("edit").isBoolean)
                assertEquals(editable, permissions.path("edit").asBoolean())
                assertTrue(permissions.path("reassign").isBoolean)
                assertEquals(false, permissions.path("reassign").asBoolean())
            }
        }

        guest.onAnotherDevice { live ->
            owner.share(project, guest)
            live.expect("access", allowProjects = true)
            checkDetails("Inicial", 1, editable = false)
            owner.call("PUT", member, 204, """{"role":"EDITOR"}""")
            live.expect("access", allowProjects = true)
            checkDetails("Inicial", 1, editable = true)
            owner.call("DELETE", member, 204)
            live.expect("access", allowProjects = true)
            guest.call("GET", "tasks/$task/plan", 404)
            owner.call("PATCH", "tasks/$task/title", 204, """{"title":"Reservada"}""")
            guest.project("Personal")
            live.expect("projects")
            owner.share(project, guest)
            live.expect("access", allowProjects = true)
            checkDetails("Reservada", 2, editable = false)
            owner.call("PATCH", "tasks/$task/title", 204, """{"title":"Revisión"}""")
            live.expect("tasks", allowProjects = true)
            checkDetails("Revisión", 3, editable = false)
        }
    }
}
