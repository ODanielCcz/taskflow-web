package com.danidev.taskflow.user

import com.danidev.taskflow.user.application.port.output.ActiveUserLookup
import com.danidev.taskflow.user.application.port.output.PasswordHasher
import com.danidev.taskflow.user.application.port.output.UserRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.*
import java.util.UUID
import java.util.concurrent.CompletableFuture

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:postgresql:17-bookworm:///users_test"])
class UserApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var passwords: PasswordHasher
    @Autowired private lateinit var users: UserRepository
    @Autowired private lateinit var activeUsers: ActiveUserLookup
    private val json = JsonMapper()
    private val client = HttpClient.newHttpClient()
    private val email = "${UUID.randomUUID()}@example.org"
    private val secret = UUID.randomUUID().toString()

    private var bearer: String? = null

    private fun request(method: String, path: String, body: String? = null): HttpResponse<String> {
        val content = body?.let { HttpRequest.BodyPublishers.ofString(it) } ?: HttpRequest.BodyPublishers.noBody()
        val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/$path"))
            .header("Content-Type", "application/json").method(method, content)
            .apply { bearer?.let { header("Authorization", "Bearer $it") } }.build()
        return client.send(req, HttpResponse.BodyHandlers.ofString())
    }

    private fun register(address: String = email, password: String = secret, name: String = " Ana ") =
        request("POST", "auth/register", json.writeValueAsString(mapOf(
            "name" to name, "email" to address, "password" to password)))

    private fun create(): UUID {
        val response = register()
        assertEquals(201, response.statusCode())
        val body = json.readTree(response.body())
        assertEquals(1, body.size())
        val id = UUID.fromString(body.path("id").asString())
        assertEquals("/api/users/$id", response.headers().firstValue("Location").orElseThrow())
        val login = request("POST", "auth/login", json.writeValueAsString(mapOf("email" to email, "password" to secret)))
        assertEquals(200, login.statusCode())
        bearer = json.readTree(login.body()).path("accessToken").asString()
        return id
    }

    private fun rename(id: UUID, password: String) = request("PATCH", "users/$id/name",
        json.writeValueAsString(mapOf("name" to "Laura", "currentPassword" to password)))

    @Test
    fun `own profile exposes only id and name`() {
        val id = create()
        val response = request("GET", "users/$id")
        assertEquals(200, response.statusCode())
        val body = json.readTree(response.body())
        assertEquals(2, body.size())
        assertEquals(id.toString(), body.path("id").asString())
        assertEquals("Ana", body.path("name").asString())
    }

    @Test
    fun `stores verifiable salted Argon2id hashes`() {
        val id = create()
        val hash = requireNotNull(jdbc.queryForObject("select password_hash from users where id=?", String::class.java, id))
        assertTrue(hash.startsWith("\$argon2id\$"))
        assertTrue(passwords.matches(secret, hash))
        assertFalse(passwords.matches("other", hash))
        assertNotEquals(hash, passwords.hash(secret))
    }

    @Test
    fun `only one concurrent normalized email registration wins`() {
        val calls = listOf(email, " ${email.uppercase()} ").map { address ->
            CompletableFuture.supplyAsync { register(address).statusCode() }
        }
        assertEquals(listOf(201, 409), calls.map { it.join() }.sorted())
        assertEquals(1, jdbc.queryForObject("select count(*) from users where email=?", Int::class.java, email))
    }

    @Test
    fun `invalid input leaves database unchanged`() {
        for (r in listOf(register(password = "short"), register(name = " "), register(address = "invalid"),
            request("POST", "auth/register", "{}"))) {
            assertEquals(400, r.statusCode())
            assertFalse(r.body().contains(secret))
        }
        assertEquals(0, jdbc.queryForObject("select count(*) from users where email=?", Int::class.java, email))
    }

    @Test
    fun `rename requires the current password`() {
        val id = create()
        assertEquals(403, rename(id, "wrong").statusCode())
        assertEquals("Ana", json.readTree(request("GET", "users/$id").body()).path("name").asString())
        assertEquals(204, rename(id, secret).statusCode())
        assertEquals("Laura", json.readTree(request("GET", "users/$id").body()).path("name").asString())
    }

    @Test
    fun `disabled users are hidden and cannot rename`() {
        val id = create()
        jdbc.update("update users set status='DISABLED' where id=?", id)
        assertEquals(401, request("GET", "users/$id").statusCode())
        assertEquals(401, rename(id, secret).statusCode())
    }

    @Test
    fun `foreign and malformed IDs have distinct errors`() {
        create()
        assertEquals(403, request("GET", "users/${UUID.randomUUID()}").statusCode())
        assertEquals(400, request("GET", "users/not-a-uuid").statusCode())
    }

    @Test
    fun `me uses the authenticated identity`() {
        val id = create()
        val me = request("GET", "users/me")
        assertEquals(200, me.statusCode())
        assertEquals(request("GET", "users/$id").body(), me.body())
    }

    @Test
    fun `another account cannot read or edit my profile even knowing my password`() {
        val id = create()
        bearer = null
        val other = "${UUID.randomUUID()}@example.org"
        assertEquals(201, register(other).statusCode())
        val auth = request("POST", "auth/login", json.writeValueAsString(mapOf("email" to other, "password" to secret)))
        bearer = json.readTree(auth.body()).path("accessToken").asString()
        assertEquals(403, request("GET", "users/$id").statusCode())
        assertEquals(403, rename(id, secret).statusCode())
        assertEquals("Ana", jdbc.queryForObject("select name from users where id=?", String::class.java, id))
    }

    @Test
    fun `profile writes require current credentials and an active account at write time`() {
        val id = create()
        val stale = requireNotNull(users.get(id))
        assertEquals(0L, activeUsers.version(id))
        jdbc.update("UPDATE users SET password_hash=?, credential_version=1 WHERE id=?", passwords.hash("new test password"), id)
        stale.rename("Obsolete")
        assertFalse(users.updateName(stale))
        assertEquals(1L, activeUsers.version(id))
        val current = requireNotNull(users.get(id))
        assertEquals("Ana", current.name)
        jdbc.update("UPDATE users SET status='DISABLED' WHERE id=?", id)
        current.rename("Disabled")
        assertFalse(users.updateName(current))
        assertNull(activeUsers.version(id))
        assertEquals("Ana", users.get(id)?.name)
    }
}
