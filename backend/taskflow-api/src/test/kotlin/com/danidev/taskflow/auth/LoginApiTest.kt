package com.danidev.taskflow.auth

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.json.JsonMapper
import org.springframework.security.oauth2.jwt.*
import java.net.URI
import java.net.http.*
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///login_test"])
class LoginApiTest {
    @Autowired private lateinit var decoder: org.springframework.security.oauth2.jwt.JwtDecoder
    @LocalServerPort private var port = 0
    @Autowired private lateinit var jdbc: JdbcTemplate
    private val json = JsonMapper()
    private val client = HttpClient.newHttpClient()
    private val email = "${UUID.randomUUID()}@example.org"
    private val password = UUID.randomUUID().toString()

    private fun post(route: String, body: String): HttpResponse<String> {
        val uri = URI.create("http://127.0.0.1:$port/api/auth/$route")
        val request = HttpRequest.newBuilder(uri).header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body)).build()
        return client.send(request, HttpResponse.BodyHandlers.ofString())
    }

    private fun register(secret: String = password): UUID {
        val response = post("register", json.writeValueAsString(mapOf(
            "name" to "Ana", "email" to email, "password" to secret)))
        assertEquals(201, response.statusCode())
        return UUID.fromString(json.readTree(response.body()).path("id").asString())
    }

    private fun login(address: String = email, secret: String = password) =
        post("login", json.writeValueAsString(mapOf("email" to address, "password" to secret)))

    private fun assertDenied(response: HttpResponse<String>) {
        assertEquals(401, response.statusCode())
        val body = json.readTree(response.body())
        assertEquals("Credenciales inválidas", body.path("detail").asString())
        assertFalse(response.body().contains(password))
        assertFalse(response.body().contains(email))
        assertFalse(response.headers().firstValue("Set-Cookie").isPresent)
    }

    @Test
    fun `normalized email returns a signed token for the registered UUID and no session cookie`() {
        val id = register()
        val response = login("  ${email.uppercase()} ")
        assertEquals(200, response.statusCode())
        val body = json.readTree(response.body())
        assertEquals(4, body.size())
        assertEquals("Bearer", body.path("tokenType").asString())
        assertEquals(900, body.path("expiresIn").asInt())
        val jwt = decoder.decode(body.path("accessToken").asString())
        assertEquals(id.toString(), jwt.subject)
        assertEquals("taskflow", jwt.claims["iss"])
        assertEquals(900L, java.time.Duration.between(jwt.issuedAt, jwt.expiresAt).seconds)
        assertFalse(jwt.claims.containsKey("password"))
        assertFalse(jwt.claims.containsKey("email"))
        assertFalse(response.headers().firstValue("Set-Cookie").isPresent)
    }

    @Test
    fun `wrong password and unknown email return the same error`() {
        val unknown = login()
        register()
        val wrong = login(secret = UUID.randomUUID().toString())
        assertDenied(unknown)
        assertDenied(wrong)
        assertEquals(json.readTree(unknown.body()), json.readTree(wrong.body()))
    }

    @Test
    fun `disabled account is denied even with the right password`() {
        val id = register()
        jdbc.update("update users set status='DISABLED' where id=?", id)
        assertDenied(login())
    }

    @Test
    fun `password whitespace is significant`() {
        val exact = " $password "
        register(exact)
        assertDenied(login())
        assertEquals(200, login(secret = exact).statusCode())
    }

    @Test
    fun `malformed payload is a client error`() {
        for (body in listOf("{", "{}", """{"email":"a@example.org"}""")) {
            val response = post("login", body)
            assertEquals(400, response.statusCode())
            assertEquals("Solicitud de login inválida", json.readTree(response.body()).path("detail").asString())
        }
    }

    @Test
    fun `blank oversized or invalid credentials are rejected`() {
        assertDenied(login(secret = "  "))
        assertDenied(login(secret = "x".repeat(257)))
        assertDenied(login("no-email"))
    }

    private fun accessToken() = json.readTree(login().body()).path("accessToken").asString()

    @Test
    fun `each login issues a unique token`() {
        register()
        assertNotEquals(decoder.decode(accessToken()).id, decoder.decode(accessToken()).id)
    }

    @Test
    fun `invalid signature is rejected`() {
        register()
        val token = accessToken()
        val index = token.lastIndexOf('.') + 1
        val changed = token.replaceRange(index, index + 1, if (token[index] == 'A') "B" else "A")
        assertThrows(org.springframework.security.oauth2.jwt.JwtException::class.java) {
            decoder.decode(changed)
        }
    }

    private fun refreshOf(r: HttpResponse<String>) =
        json.readTree(r.body()).path("refreshToken").asString().also { assertEquals(43, it.length) }

    private fun renew(token: String, route: String = "refresh") =
        post(route, json.writeValueAsString(mapOf("refreshToken" to token)))

    @Test
    fun `rotation preserves identity and stores a digest`() {
        val id = register()
        val first = login()
        val raw = refreshOf(first)
        val stored = jdbc.queryForObject("select current_hash from refresh_sessions where user_id=?", ByteArray::class.java, id)
        assertArrayEquals(java.security.MessageDigest.getInstance("SHA-256").digest(raw.toByteArray()), stored)
        val next = renew(raw)
        assertEquals(200, next.statusCode())
        assertNotEquals(raw, refreshOf(next))
        val jwt = decoder.decode(json.readTree(next.body()).path("accessToken").asString())
        assertEquals(id.toString(), jwt.subject)
        assertNotEquals(decoder.decode(json.readTree(first.body()).path("accessToken").asString()).id, jwt.id)
    }

    @Test
    fun `reuse revokes the successor but leaves another session active`() {
        register()
        val raw = refreshOf(login())
        val other = refreshOf(login())
        val next = refreshOf(renew(raw))
        assertDenied(renew(raw))
        assertDenied(renew(next))
        assertEquals(200, renew(other).statusCode())
    }

    @Test
    fun `logout is idempotent and prevents renewal`() {
        register()
        val raw = refreshOf(login())
        repeat(2) { assertEquals(204, renew(raw, "logout").statusCode()) }
        assertDenied(renew(raw))
    }

    @Test
    fun `expired sessions are denied`() {
        val id = register()
        val raw = refreshOf(login())
        jdbc.update("update refresh_sessions set expires_at=now() where user_id=?", id)
        assertDenied(renew(raw))
    }

    @Test
    fun `disabled user cannot renew`() {
        val id = register()
        val raw = refreshOf(login())
        jdbc.update("update users set status='DISABLED' where id=?", id)
        assertDenied(renew(raw))
    }

    @Test
    fun `only one concurrent renewal succeeds`() {
        register()
        val raw = refreshOf(login())
        val jobs = List(2) { java.util.concurrent.CompletableFuture.supplyAsync { renew(raw) } }
        val results = jobs.map { it.join() }
        assertEquals(listOf(200, 401), results.map { it.statusCode() }.sorted())
        assertDenied(renew(refreshOf(results.single { it.statusCode() == 200 })))
    }

    private fun get(path: String, token: String? = null): Int {
        val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/$path"))
        if (token != null) req.header("Authorization", "Bearer $token")
        return client.send(req.build(), HttpResponse.BodyHandlers.ofString()).statusCode()
    }

    @Test
    fun `anonymous requests require authentication`() {
        assertEquals(401, get("tasks"))
        assertEquals(401, get("users/me"))
        assertEquals(401, get("users/${UUID.randomUUID()}"))
    }

    @Test
    fun `refresh credentials and malformed tokens are not access tokens`() {
        register()
        assertEquals(401, get("tasks", refreshOf(login())))
        assertEquals(401, get("users/me", "invalid"))
    }

    @Test
    fun `renewed access token works even after refresh session closes until expiry`() {
        register()
        val pair = renew(refreshOf(login()))
        val token = json.readTree(pair.body()).path("accessToken").asString()
        assertEquals(204, renew(refreshOf(pair), "logout").statusCode())
        assertEquals(200, get("users/me", token))
    }

    @Test
    fun `expired or foreign issuer tokens are rejected over HTTP`() {
        val id = register()
        val key = javax.crypto.spec.SecretKeySpec(ByteArray(32), "HmacSHA256")
        val alg = org.springframework.security.oauth2.jose.jws.MacAlgorithm.HS256
        val encoder = NimbusJwtEncoder.withSecretKey(key).algorithm(alg).build()
        fun signed(issuer: String, seconds: Long): String {
            val now = java.time.Instant.now()
            val claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString())
                .issuedAt(now.minusSeconds(900)).expiresAt(now.plusSeconds(seconds)).build()
            return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(alg).build(), claims)).tokenValue
        }
        assertEquals(200, get("users/me", signed("taskflow", 300)))
        assertEquals(401, get("users/me", signed("taskflow", -300)))
        assertEquals(401, get("users/me", signed("another", 300)))
    }
}
