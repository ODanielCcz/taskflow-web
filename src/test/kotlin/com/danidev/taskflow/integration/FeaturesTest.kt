package com.danidev.taskflow.integration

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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:postgresql:17-bookworm:///features"])
class FeaturesTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var limits: com.danidev.taskflow.auth.infrastructure.OperationalSecurity
    private val client = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val password = UUID.randomUUID().toString()
    private val email = "${UUID.randomUUID()}@example.org"
    private var token = ""
    private fun call(method: String, path: String, expected: Int, body: String = ""): String {
        val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/$path"))
            .header("Content-Type","application/json")
        if (token.isNotEmpty()) req.header("Authorization","Bearer $token")
        val res = client.send(req.method(method, HttpRequest.BodyPublishers.ofString(body)).build(),
            HttpResponse.BodyHandlers.ofString())
        assertEquals(expected, res.statusCode(), "$method $path")
        return res.body()
    }
    private fun login(address: String = email, secret: String = password): String {
        token = ""
        val result = json.readTree(call("POST","api/auth/login",200,
            """{"email":"$address","password":"$secret"}"""))
        token = result.path("accessToken").asString()
        return result.path("refreshToken").asString()
    }
    private fun register(address: String = email): String {
        token = ""
        val response = call("POST","api/auth/register",201,
            """{"name":"Ana","email":"$address","password":"$password"}""")
        login(address)
        return json.readTree(response).path("id").asString()
    }

    @Test
    fun `planning search subtasks trash and statistics respect owners`() {
        register()
        val owner = token
        val id = json.readTree(call("POST","api/tasks",201,"""{"title":"Book"}""")).path("id").asString()
        val task = "api/tasks/$id"
        val plan = """{"priority":"HIGH","dueDate":"2020-01-01","category":"Work","tags":["api","abc"]}"""
        call("PUT","$task/plan",204,plan)
        val item = json.readTree(call("POST","$task/subtasks",201,"""{"title":"Read"}""")).path("id").asString()
        call("PATCH","$task/subtasks/$item",204,"""{"done":true}""")
        assertTrue(call("GET","$task/plan",200).contains("\"done\":true"))
        val search = "api/tasks/search?q=book&category=Work&tag=api&priority=HIGH&dueBefore=2021-01-01"
        assertTrue(call("GET",search,200).contains(id))
        assertEquals("[]",call("GET","api/tasks/search?tag=other",200))
        assertEquals(1,json.readTree(call("GET","api/tasks/stats",200)).path("overdue").asInt())
        register("${UUID.randomUUID()}@example.org")
        assertEquals("[]",call("GET",search,200))
        call("PUT","$task/plan",404,plan)
        call("DELETE","$task/subtasks/$item",404)
        val other = token
        token = owner
        call("DELETE",task,204)
        call("GET",task,404)
        assertTrue(call("GET","api/tasks/trash",200).contains(id))
        token = other
        call("POST","$task/restore",404)
        token = owner
        call("POST","$task/restore",204)
        call("DELETE","$task/subtasks/$item",204)
        call("GET",task,200)
    }

    @Test
    fun `sessions password rotation account deletion and permissions`() {
        register()
        val old = login()
        val me = "api/users/me"
        call("GET","api/admin/audit",403)
        assertEquals(2,json.readTree(call("GET","$me/sessions",200)).size())
        val next = UUID.randomUUID().toString()
        call("PUT","$me/password",204,"""{"currentPassword":"$password","newPassword":"$next"}""")
        call("GET",me,401)
        token = ""
        call("POST","api/auth/refresh",401,"""{"refreshToken":"$old"}""")
        login(secret = next)
        call("DELETE","$me/sessions",204)
        call("GET",me,401)
        login(secret = next)
        call("DELETE",me,204,"""{"currentPassword":"$next"}""")
        call("GET",me,401)
    }

    @Test
    fun `anonymous recovery never discloses accounts and metrics are private`() {
        val request = """{"email":"$email"}"""
        val before = call("POST","api/auth/recovery",202,request)
        register()
        token = ""
        assertEquals(before,call("POST","api/auth/recovery",202,request))
        call("GET","actuator/health",200)
        call("GET","actuator/prometheus",401)
    }

    @Test
    fun `administrator audit contains events without credentials`() {
        val id = register()
        db.update("update users set account_role='ADMIN' where id=?::uuid", id)
        val audit = call("GET","api/admin/audit",200)
        assertTrue(audit.contains("LOGIN_OK"))
        assertFalse(audit.contains(password))
        assertFalse(audit.contains(token))
    }

    @Test
    fun `the rate limit returns 429 and cleanup preserves live sessions`() {
        val id = register()
        val count = db.queryForObject("select count(*) from refresh_sessions where user_id=?::uuid", Int::class.java, id)
        assertEquals(1, count)
        try {
            db.update("update auth_limits set attempts=10000,expires_at=now()+interval '1 minute'")
            call("POST","api/auth/recovery",429,"""{"email":"$email"}""")
            db.update("update auth_limits set expires_at=now()-interval '1 second'")
            db.update("insert into refresh_sessions values (?,?::uuid,?,now()-interval '1 minute')",
                UUID.randomUUID(), id, ByteArray(32))
            limits.cleanup()
            assertEquals(0, db.queryForObject("select count(*) from auth_limits",Int::class.java))
            assertEquals(1, db.queryForObject("select count(*) from refresh_sessions where user_id=?::uuid", Int::class.java,id))
        } finally {
            db.update("delete from auth_limits")
        }
    }

    @Test
    fun `session revocation cannot remove another account's sessions`() {
        register()
        val target = login()
        val sessions = json.readTree(call("GET","api/users/me/sessions",200))
        register("${UUID.randomUUID()}@example.org")
        for (entry in sessions) {
            val id = entry.path("id").asString()
            call("DELETE","api/users/me/sessions/$id",204)
        }
        token = ""
        call("POST","api/auth/refresh",200,"""{"refreshToken":"$target"}""")
    }
}
