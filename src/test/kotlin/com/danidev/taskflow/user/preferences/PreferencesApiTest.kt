package com.danidev.taskflow.user.preferences

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.UUID

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:postgresql:17-bookworm:///users_test"],
)
class PreferencesApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    private val client = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val path = "users/me/preferences"
    private val custom = """{"timeZone":"America/Mexico_City","firstDayOfWeek":0,"initialView":"calendario",
        "theme":"system","inAppNotifications":false,"emailNotifications":true}"""
    private val defaults = """{"timeZone":null,"firstDayOfWeek":1,"initialView":"hoy",
        "theme":"dark","inAppNotifications":true,"emailNotifications":false}"""

    private fun call(
        method: String,
        url: String,
        token: String? = null,
        body: String = "",
        expected: Int = 200,
    ): String {
        val request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/$url"))
            .header("Content-Type", "application/json")
            .method(method, HttpRequest.BodyPublishers.ofString(body))
            .apply { if (token != null) header("Authorization", "Bearer $token") }
            .build()
        val response = client.send(request, HttpResponse.BodyHandlers.ofString())
        assertEquals(expected, response.statusCode(), "$method /api/$url")
        return response.body()
    }

    private data class Account(val id: UUID, val token: String, val password: String)

    private fun register(): Account {
        val email = "${UUID.randomUUID()}@example.org"
        val password = UUID.randomUUID().toString()
        val credentials = """"email":"$email","password":"$password""""
        val created = call("POST", "auth/register", body = """{"name":"Ana",$credentials}""", expected = 201)
        val token = json.readTree(call("POST", "auth/login", body = "{$credentials}")).path("accessToken").asString()
        return Account(UUID.fromString(json.readTree(created).path("id").asString()), token, password)
    }

    @Test
    fun `settings belong to the authenticated user and disappear on deletion`() {
        call("GET", path, expected = 401)
        call("PUT", path, body = custom, expected = 401)
        call("PATCH", "$path/theme", body = """{"theme":"light"}""", expected = 401)
        val ana = register()
        val luis = register()
        assertEquals(json.readTree(defaults), json.readTree(call("GET", path, ana.token)))
        assertEquals(json.readTree(custom), json.readTree(call("PUT", path, ana.token, custom)))
        assertEquals(json.readTree(custom), json.readTree(call("GET", path, ana.token)))
        assertEquals(json.readTree(defaults), json.readTree(call("GET", path, luis.token)))
        call("DELETE", "users/me", ana.token, """{"currentPassword":"${ana.password}"}""", 204)
        assertEquals(0, db.queryForObject("SELECT count(*) FROM user_preferences WHERE user_id=?", Int::class.java, ana.id))
        call("GET", path, ana.token, expected = 401)
    }

    @Test
    fun `quick theme changes preserve other preferences and each account may return to device time`() {
        val user = register().token
        fun lightMode() = json.readTree(call("PATCH", "$path/theme", user, """{"theme":"light"}"""))
        assertEquals(json.readTree(defaults.replace("dark", "light")), lightMode())
        call("PUT", path, user, custom)
        assertEquals(json.readTree(custom.replace("system", "light")), lightMode())
        val current = call("GET", path, user)
        assertEquals(json.readTree(custom.replace("system", "light")), json.readTree(current))
        assertEquals(json.readTree(defaults), json.readTree(call("PUT", path, user, defaults)))
    }

    @Test
    fun `unknown time zones invalid selections and incomplete writes are rejected atomically`() {
        val token = register().token
        call("PUT", path, token, custom)
        for (input in listOf(
            "{}",
            custom.replace("America/Mexico_City", "America/Invalid"),
            custom.replace("America/Mexico_City", "SystemV/EST5EDT"),
            custom.replace("America/Mexico_City", "+03:00"),
            custom.replace("Week\":0", "Week\":2"),
            custom.replace("calendario", "admin"),
            custom.replace("system", "invalid"),
            custom.replace(",\"emailNotifications\":true", ""),
            custom.replace("Notifications\":false", "Notifications\":null"),
        )) {
            call("PUT", path, token, input, 400)
        }
        call("PATCH", "$path/theme", token, """{"theme":"custom"}""", 400)
        assertEquals(json.readTree(custom), json.readTree(call("GET", path, token)))
    }
}
