package com.danidev.taskflow.integration

import com.danidev.taskflow.user.application.port.input.FindUserUseCase
import com.danidev.taskflow.user.infrastructure.adapter.output.Delivery
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.annotation.Import
import org.springframework.context.event.EventListener
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.*
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

@Import(FeaturesTest.TestInbox::class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///features"])
class FeaturesTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var retention: com.danidev.taskflow.shared.infrastructure.adapter.input.scheduling.RetentionSchedule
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

    class TestInbox {
        private val deliveries = ConcurrentHashMap<String, Delivery>()

        @EventListener
        fun capture(delivery: Delivery) {
            deliveries[delivery.address] = delivery
        }

        fun code(address: String) = requireNotNull(deliveries.remove(address)).code
    }

    @Autowired private lateinit var inbox: TestInbox
    @Autowired private lateinit var profiles: FindUserUseCase

    @Test
    fun `profile use case requires an authenticated actor even without the HTTP adapter`() {
        val id = UUID.fromString(register())
        assertThrows(AuthenticationCredentialsNotFoundException::class.java) { profiles.find(id) }
    }

    @Test
    fun `verification and recovery consume distinct codes only after a successful transaction`() {
        register()
        call("POST", "api/users/me/verification", 202)
        val verification = """{"code":"${inbox.code(email)}"}"""
        call("POST", "api/auth/verify", 204, verification)
        call("POST", "api/auth/verify", 400, verification)
        assertTrue(json.readTree(call("GET", "api/users/me/settings", 200)).path("verified").asBoolean())

        call("POST", "api/auth/recovery", 202, """{"email":"$email"}""")
        val code = inbox.code(email)
        call("POST", "api/auth/verify", 400, """{"code":"$code"}""")
        call("POST", "api/auth/reset", 400, """{"code":"$code","newPassword":"short"}""")
        val next = UUID.randomUUID().toString()
        val replacement = """{"code":"$code","newPassword":"$next"}"""
        call("POST", "api/auth/reset", 204, replacement)
        call("GET", "api/users/me", 401)
        token = ""
        call("POST", "api/auth/reset", 400, replacement)
        login(secret = next)
        call("GET", "api/users/me", 200)
    }

    @Test
    fun `session expiry is a portable ISO instant`() {
        register()
        val session = json.readTree(call("GET", "api/users/me/sessions", 200)).single()
        assertTrue(java.time.Instant.parse(session.path("expiresAt").asString()).isAfter(java.time.Instant.now()))
    }

    @Test
    fun `dashboard rejects page offsets outside the list contract`() {
        register()
        for (path in listOf("page", "search", "trash")) {
            call("GET", "api/tasks/$path?page=2147483647&size=2", 400)
        }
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
    fun `each module cleans up expired records without deleting valid ones`() {
        val owner = UUID.fromString(register())
        val project = UUID.randomUUID()
        db.update(
            "INSERT INTO projects(id,owner_id,name,color,icon) VALUES (?,?,'Retention','#123456','folder')",
            project, owner,
        )
        db.update(
            """INSERT INTO project_invitations(id,project_id,email,role,expires_at) VALUES
               (?,?,'old@example.org','VIEWER',now()-interval '1 day'),
               (?,?,'new@example.org','VIEWER',now()+interval '1 day')""",
            UUID.randomUUID(), project, UUID.randomUUID(), project,
        )
        db.update(
            """INSERT INTO account_codes(user_id,purpose,digest,expires_at) VALUES
               (?,'VERIFY',?,now()-interval '1 hour'), (?,'RESET',?,now()+interval '1 hour')""",
            owner, UUID.randomUUID().toString().toByteArray(), owner, UUID.randomUUID().toString().toByteArray(),
        )
        db.update(
            """INSERT INTO security_audit(actor,event,occurred_at) VALUES
               (?,'OLD',now()-interval '91 days'), (?,'RECENT',now()-interval '89 days')""",
            owner, owner,
        )

        retention.cleanup()

        fun retained(sql: String, id: UUID) = db.queryForList(sql, String::class.java, id)
        assertEquals(listOf("new@example.org"), retained("SELECT email FROM project_invitations WHERE project_id=?", project))
        assertEquals(listOf("RESET"), retained("SELECT purpose FROM account_codes WHERE user_id=?", owner))
        assertEquals(listOf("RECENT"), retained(
            "SELECT event FROM security_audit WHERE actor=? AND event IN ('OLD','RECENT')", owner,
        ))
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
            retention.cleanup()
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

    @Test
    fun `dashboard pagination filters aggregates and ownership`() {
        register()
        val day = "2026-12-31"
        fun get(path: String) = json.readTree(call("GET", "api/tasks/$path", 200))
        val ids = (1..3).map { n ->
            val id = json.readTree(call("POST", "api/tasks", 201, """{"title":"Item $n"}""")).path("id").asString()
            val due = if (n == 1) day else "2027-01-01"
            call("PUT", "api/tasks/$id/plan", 204,
                """{"priority":"HIGH","dueDate":"$due","category":"Curso","tags":["web"]}""")
            id
        }
        val page = "page?q=web&priority=HIGH&size=2"
        val first = get(page)
        assertTrue(first.path("hasMore").asBoolean())
        val last = get("$page&page=1")
        assertFalse(last.path("hasMore").asBoolean())
        assertEquals(3, (first.path("items").toList() + last.path("items").toList()).toSet().size)
        assertEquals(1, get("page?agenda=$day").path("items").size())
        assertEquals(2, get("page?status=PENDING&after=$day").path("items").size())
        assertEquals(1, get("page?on=$day&q=curso").path("items").size())
        assertEquals(1, get("month?day=$day").path(day).asInt())
        assertEquals(0, get("month?day=$day&priority=LOW").size())
        call("GET", "api/tasks/page?size=101", 400)
        call("GET", "api/tasks/page?on=$day&after=$day", 400)
        call("DELETE", "api/tasks/${ids.last()}", 204)
        val counts = get("counters?day=$day")
        assertEquals(2, counts.path("total").asInt())
        assertEquals(1, counts.path("today").asInt())
        assertEquals(1, counts.path("upcoming").asInt())
        assertEquals(1, counts.path("trash").asInt())
        assertEquals(2, counts.path("priorities").path("HIGH").asInt())
        register("${UUID.randomUUID()}@example.org")
        assertEquals(0, get("page").path("items").size())
        assertEquals(0, get("month?day=$day").size())
        assertEquals(0, get("counters?day=$day").path("total").asInt())
        assertEquals(0, get("page?trash=true").path("items").size())
    }

    @Test
    fun `browser rotates HttpOnly cookie only for the current origin and rejects revoked sessions`() {
        register()
        fun web(action: String, cookie: String = "", site: String? = "same-origin"): HttpResponse<String> {
            val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/auth/$action"))
                .header("X-TaskFlow-Web", "1").header("Content-Type", "application/json")
            if (site != null) req.header("Sec-Fetch-Site", site)
            if (cookie.isNotEmpty()) req.header("Cookie", cookie)
            val body = if (action == "login") """{"email":"$email","password":"$password"}""" else "{}"
            return client.send(req.POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString())
        }
        // Older clients without Fetch Metadata must still send the explicit web header.
        val login = web("login", site = null)
        assertEquals(200, login.statusCode())
        assertFalse(login.body().contains("refreshToken"))
        val header = login.headers().firstValue("Set-Cookie").orElseThrow()
        for (flag in listOf("HttpOnly", "Secure", "SameSite=Strict", "Path=/")) assertTrue(header.contains(flag))
        val old = header.substringBefore(";")
        for (site in listOf("cross-site", "same-site", "none")) {
            val rejected = web("refresh", old, site)
            assertEquals(403, rejected.statusCode())
            assertTrue(rejected.headers().firstValue("Cache-Control").orElse("").contains("no-store"))
            assertFalse(rejected.headers().firstValue("Set-Cookie").isPresent)
        }
        val rotated = web("refresh", old)
        assertEquals(200, rotated.statusCode())
        val next = rotated.headers().firstValue("Set-Cookie").orElseThrow().substringBefore(";")
        assertNotEquals(old, next)
        val logout = web("logout", next)
        assertEquals(204, logout.statusCode())
        assertTrue(logout.headers().firstValue("Set-Cookie").orElseThrow().contains("Max-Age=0"))
        assertEquals(401, web("refresh", next).statusCode())
        assertEquals(401, web("refresh").statusCode())
    }

    @Autowired private lateinit var verifier: com.danidev.taskflow.auth.application.port.output.CredentialVerifier
    @Autowired private lateinit var sessions: com.danidev.taskflow.auth.application.port.output.Sessions

    @Test
    fun `session refuses stale verification after credential change`() {
        register()
        val account = verifier.verify(email, password)
        val next = UUID.randomUUID().toString()
        call("PUT","api/users/me/password",204,
            """{"currentPassword":"$password","newPassword":"$next"}""")
        assertThrows(com.danidev.taskflow.auth.application.InvalidCredentials::class.java) { sessions.open(account) }
    }

    @Test
    fun `account confirmations share an independent audited limit`() {
        val id = register()
        val wrong = """{"currentPassword":"wrong","newPassword":"$password","name":"Ana"}"""
        call("DELETE","api/users/me",403,"""{"currentPassword":"wrong"}""")
        db.update("update auth_limits set attempts=10 where bucket=?", "confirm:$id")
        call("PUT","api/users/me/password",429,wrong)
        call("PATCH","api/users/$id/name",429,wrong)
        assertEquals(1, db.queryForObject(
            "select count(*) from security_audit where actor=?::uuid and event='CONFIRM_DENIED'",Int::class.java,id))
    }

    @Test
    fun `reused token is audited against its owner`() {
        val id = register()
        val raw = login()
        val body = """{"refreshToken":"$raw"}"""
        token = ""
        call("POST","api/auth/refresh",200,body)
        call("POST","api/auth/refresh",401,body)
        for (event in listOf("LOGIN_OK","REFRESH_REUSE")) {
            assertTrue(db.queryForList("select id from security_audit where actor=?::uuid and event=?",id,event).isNotEmpty())
        }
    }

    @Test
    fun `bad text and account requests return meaningful client errors`() {
        register()
        call("POST","api/tasks",400,"""{"title":"a\u0000b"}""")
        call("GET","api/tasks/search?q=a%00b",400)
        val url = "api/users/me/password"
        assertTrue(call("PUT",url,400,"{").contains("usuario"))
        assertTrue(call("PUT",url,400,"""{"currentPassword":"$password","newPassword":"x"}""").contains("detail"))
        assertTrue(call("POST","api/auth/verify",400,"""{"code":"x"}""").contains("caducado"))
    }

    @Test
    fun `development OpenAPI includes dashboard security`() {
        val spec = json.readTree(call("GET","v3/api-docs",200))
        val paths = spec.path("paths")
        val params = paths.path("/api/tasks/page").path("get").path("parameters")
        assertTrue(params.any { it.path("name").asString() == "size" })
        assertFalse(paths.toString().contains("!X-TaskFlow-Web"))
        assertTrue(spec.path("paths").path("/api/tasks/page").path("get").path("security").toString().contains("bearer"))
    }
}
