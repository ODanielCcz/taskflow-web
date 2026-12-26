package com.danidev.taskflow.delivery

import com.danidev.taskflow.auth.application.port.output.TokenGenerator
import com.danidev.taskflow.testing.ReminderContract
import org.awaitility.Awaitility.await
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.sql.Timestamp
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = [
        "server.address=127.0.0.1", "spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///delivery_api",
        "taskflow.events.enabled=false",
    ],
)
class ReminderDeliveryApiTest {
    @Autowired private lateinit var db: JdbcTemplate
    @Autowired private lateinit var tokens: TokenGenerator
    @Value("\${taskflow.service.key}") private lateinit var key: String
    @LocalServerPort private var port = 0
    private val owner = UUID.randomUUID()
    private val task = UUID.randomUUID()
    private val reminder = UUID.randomUUID()
    private val delivery = UUID.randomUUID()
    private val email = "$owner@example.org"
    private val path = "/internal/v1/reminders/$reminder"
    private lateinit var due: Instant
    private val json = JsonMapper()
    private val client = HttpClient.newHttpClient()

    @BeforeEach
    fun schedule() {
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Ana',?,'unused','ACTIVE',true,now())""", owner, email,
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", owner)
        db.update(
            "INSERT INTO tasks(id,owner_id,title,status,created_at) VALUES (?,?,'Riego','PENDING',now())",
            task, owner,
        )
        due = db.queryForObject(
            """INSERT INTO task_reminders(id,task_id,user_id,remind_at,time_zone)
               VALUES (?,?,?,clock_timestamp()-interval '1 minute','UTC') RETURNING remind_at""",
            Timestamp::class.java, reminder, task, owner,
        )!!.toInstant()
    }

    private fun request(
        method: String, route: String, body: String = "", keys: List<String> = listOf(key), jwt: String? = null,
        timeout: Duration = Duration.ofSeconds(12),
    ): HttpResponse<String> {
        val builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port$route"))
            .timeout(timeout)
            .header("Content-Type", "application/json")
            .method(method, HttpRequest.BodyPublishers.ofString(body))
        for (value in keys) builder.header("X-TaskFlow-Service-Key", value)
        if (jwt != null) builder.header("Authorization", "Bearer $jwt")
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofString())
    }

    private fun authorization(id: UUID = delivery, taskId: UUID = task, at: Instant = due) =
        """{"taskId":"$taskId","dueAt":"$at","deliveryId":"$id"}"""

    private fun authorize(id: UUID = delivery, taskId: UUID = task, at: Instant = due): String {
        val response = request("POST", "$path/authorize", authorization(id, taskId, at))
        assertEquals(200, response.statusCode())
        assertTrue(response.headers().firstValue("Cache-Control").orElse("").contains("no-store"))
        assertTrue(response.headers().allValues("Set-Cookie").isEmpty())
        return response.body()
    }

    private fun decision(expected: String, body: String = authorize()) {
        assertEquals(json.readTree("""{"decision":"$expected"}"""), json.readTree(body))
    }

    private fun ready(address: String = email, title: String = "Riego") {
        val expected = """{"decision":"READY","address":"$address","title":"$title"}"""
        assertEquals(json.readTree(expected), json.readTree(authorize()))
    }

    private fun receipt(result: String, id: UUID = delivery) {
        val body = """{"deliveryId":"$id","result":"$result"}"""
        val response = request("PUT", "$path/receipt", body)
        assertEquals(204, response.statusCode())
        assertTrue(response.body().isEmpty())
        assertTrue(response.headers().firstValue("Cache-Control").orElse("").contains("no-store"))
        assertTrue(response.headers().allValues("Set-Cookie").isEmpty())
    }

    private fun status() = db.queryForObject(
        "SELECT email_status FROM task_reminders WHERE id=?", String::class.java, reminder,
    )

    @Test
    fun `provider honors the worker v1 examples without leaking data after consent changes`() {
        val contract = ReminderContract(reminder, task, delivery, due)
        fun checkResponse(expected: String) {
            val response = request("POST", contract.authorize, contract.request)
            assertEquals(200, response.statusCode())
            assertEquals(json.readTree(expected), json.readTree(response.body()))
        }
        checkResponse(contract.ready(email))
        db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", owner)
        checkResponse(contract.defer)
        assertEquals(204, request("PUT", contract.receipt, contract.sent).statusCode())
        checkResponse(contract.stop)
    }

    @Test
    fun `the internal routes require exactly one service key even for an authenticated owner`() {
        val token = tokens.generate(owner).accessToken
        assertEquals(200, request("GET", "/api/users/me", keys = emptyList(), jwt = token).statusCode())
        assertEquals(401, request("GET", "/api/users/me").statusCode())
        assertEquals(401, request("POST", "$path/authorize", authorization(), jwt = token).statusCode())
        val receipt = """{"deliveryId":"$delivery","result":"OMITTED"}"""
        val credentials = listOf(emptyList(), listOf("invalid"), listOf(key, key), listOf(key, "invalid"))
        for (keys in credentials) {
            for (response in listOf(
                request("POST", "$path/authorize", authorization(), keys),
                request("PUT", "$path/receipt", receipt, keys),
                request("POST", "$path/authorize", authorization(), keys, token),
            )) {
                assertEquals(401, response.statusCode())
                assertTrue(response.body().isEmpty())
                assertTrue(response.headers().allValues("Set-Cookie").isEmpty())
            }
        }
        assertNull(status())
        ready()
    }

    @Test
    fun `the service contract is absent from OpenAPI and accepts only canonical routes`() {
        val spec = request("GET", "/v3/api-docs", keys = emptyList())
        assertEquals(200, spec.statusCode())
        assertTrue(spec.body().contains("/api/tasks"))
        assertFalse(spec.body().contains("/internal/"))
        assertFalse(spec.body().contains("X-TaskFlow-Service-Key"))
        for (url in listOf(
            "$path/%61uthorize", "$path/authorize/", "$path/authorize;v=1", "$path//authorize",
            "/%69nternal/v1/reminders/$reminder/authorize",
        )) {
            val response = request("POST", url, authorization())
            assertTrue(response.statusCode() in 400..499, url)
            assertFalse(response.body().contains(email))
        }
        assertNull(status())
    }

    @Test
    fun `a viewer must still belong to the project and receives only their own mail`() {
        val viewer = UUID.randomUUID()
        val project = UUID.randomUUID()
        db.update(
            """INSERT INTO users(id,name,email,password_hash,status,verified,created_at)
               VALUES (?,'Leo',?,'unused','ACTIVE',true,now())""", viewer, "$viewer@example.org",
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", viewer)
        db.update(
            "INSERT INTO projects(id,owner_id,name,color,icon) VALUES (?,?,'Huerto','#124Af8','book')", project, owner,
        )
        db.update("UPDATE tasks SET project_id=? WHERE id=?", project, task)
        db.update("UPDATE task_reminders SET user_id=? WHERE id=?", viewer, reminder)
        decision("STOP")
        db.update("INSERT INTO project_members(project_id,user_id,role) VALUES (?,?,'VIEWER')", project, viewer)
        ready("$viewer@example.org")
        db.update("DELETE FROM project_members WHERE project_id=? AND user_id=?", project, viewer)
        decision("STOP")
        receipt("SENT")
    }

    @Test
    fun `the same delivery can resume using only current content and consent`() {
        ready()
        assertEquals("CLAIMED", status())
        decision("STOP", authorize(UUID.randomUUID()))
        db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", owner)
        decision("DEFER")
        db.update("UPDATE user_preferences SET email_notifications=true WHERE user_id=?", owner)
        db.update("UPDATE tasks SET title='Jardín' WHERE id=?", task)
        db.update("UPDATE users SET email=? WHERE id=?", "new-$email", owner)
        ready("new-$email", "Jardín")
    }

    @Test
    fun `an early reminder or a missing authorized address defers without a claim`() {
        val future = due.plusSeconds(3600)
        db.update("UPDATE task_reminders SET remind_at=? WHERE id=?", Timestamp.from(future), reminder)
        decision("DEFER", authorize(at = future))
        db.update("UPDATE task_reminders SET remind_at=? WHERE id=?", Timestamp.from(due), reminder)
        db.update("UPDATE users SET verified=false WHERE id=?", owner)
        decision("DEFER")
        db.update("UPDATE users SET verified=true,status='DISABLED' WHERE id=?", owner)
        decision("DEFER")
        db.update("UPDATE users SET status='ACTIVE' WHERE id=?", owner)
        db.update("DELETE FROM user_preferences WHERE user_id=?", owner)
        decision("DEFER")
        assertNull(status())
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", owner)
        ready()
    }

    @Test
    fun `stale time identity expired window and historical claims never reveal content`() {
        decision("STOP", authorize(taskId = UUID.randomUUID()))
        decision("STOP", authorize(at = due.plusNanos(1)))
        val expired = due.minusSeconds(900)
        db.update("UPDATE task_reminders SET remind_at=? WHERE id=?", Timestamp.from(expired), reminder)
        decision("STOP", authorize(at = expired))
        assertNull(status())
        db.update("UPDATE task_reminders SET remind_at=?, email_status='CLAIMED' WHERE id=?", Timestamp.from(due), reminder)
        decision("STOP", authorize(reminder))
        receipt("OMITTED", reminder)
        assertEquals("CLAIMED", status())
    }

    @Test
    fun `competing authorizations bind only one delivery and ignore the other receipt`() {
        val other = UUID.randomUUID()
        val requests = listOf(delivery, other).associateWith { id -> CompletableFuture.supplyAsync { authorize(id) } }
        val decisions = requests.mapValues { json.readTree(it.value.get(10, TimeUnit.SECONDS))["decision"].asString() }
        assertEquals(listOf("READY", "STOP"), decisions.values.sorted())
        val winner = decisions.filterValues { it == "READY" }.keys.single()
        val loser = decisions.filterValues { it == "STOP" }.keys.single()
        receipt("SENT", loser)
        receipt("OMITTED", loser)
        assertEquals("CLAIMED", status())
        receipt("SENT", winner)
        receipt("SENT", winner)
        receipt("FAILED", winner)
        receipt("OMITTED", winner)
        assertEquals("SENT", status())
        decision("STOP", authorize(winner))
    }

    @Test
    fun `a failure cannot precede authorization or turn into a success`() {
        receipt("FAILED")
        receipt("SENT")
        assertNull(status())
        ready()
        receipt("FAILED")
        receipt("SENT")
        assertEquals("FAILED", status())
        decision("STOP")
    }

    @Test
    fun `an obsolete omission cannot cancel a future or still eligible unclaimed reminder`() {
        db.update("UPDATE task_reminders SET remind_at=now()+interval '1 hour' WHERE id=?", reminder)
        receipt("OMITTED", UUID.randomUUID())
        db.update("UPDATE task_reminders SET remind_at=? WHERE id=?", Timestamp.from(due), reminder)
        receipt("OMITTED", UUID.randomUUID())
        assertNull(status())
        ready()
    }

    @Test
    fun `an expired reminder can be closed by omission even if it was never claimed`() {
        db.update("UPDATE task_reminders SET remind_at=now()-interval '16 minutes' WHERE id=?", reminder)
        receipt("OMITTED")
        receipt("OMITTED", UUID.randomUUID())
        assertEquals(delivery, db.queryForObject(
            "SELECT email_delivery_id FROM task_reminders WHERE id=? AND email_finalized", UUID::class.java, reminder,
        ))
        assertNull(status())
    }

    @Test
    fun `misformatted requests are rejected without echoing their contents or changing state`() {
        for ((method, action, body) in listOf(
            Triple("POST", "authorize", """{"taskId":"$email"}"""),
            Triple("POST", "authorize", """{"taskId":"$task","deliveryId":"$delivery"}"""),
            Triple("PUT", "receipt", """{"deliveryId":"$delivery","result":"$email"}"""),
            Triple("PUT", "receipt", """{"deliveryId":"$delivery","result":0}"""),
        )) {
            val response = request(method, "$path/$action", body)
            assertEquals(400, response.statusCode())
            assertFalse(response.body().contains(email))
        }
        assertNull(status())
    }

    @Test
    fun `an omitted delivery stays closed and late receipts cannot affect a replacement`() {
        ready()
        receipt("OMITTED")
        assertNull(status())
        decision("STOP")
        val replacement = UUID.randomUUID()
        db.update("UPDATE task_reminders SET id=? WHERE id=?", replacement, reminder)
        receipt("FAILED")
        decision("STOP")
        val route = "/internal/v1/reminders/$replacement/authorize"
        val response = request("POST", route, authorization(UUID.randomUUID()))
        assertEquals(200, response.statusCode())
        assertEquals("READY", json.readTree(response.body())["decision"].asString())
    }

    @Test
    fun `rescheduling a sent reminder through the user API clears its receipt before emitting the new event`() {
        ready()
        receipt("SENT")
        val tomorrow = LocalDate.now(ZoneOffset.UTC).plusDays(1).atTime(12, 0)
        val scheduleBody = """{"localTime":"$tomorrow","timeZone":"UTC"}"""
        val response = request("PUT", "/api/tasks/$task/reminder", scheduleBody, emptyList(), tokens.generate(owner).accessToken)
        assertEquals(204, response.statusCode())
        val next = db.queryForMap(
            "SELECT id,email_status,email_delivery_id,email_finalized FROM task_reminders WHERE task_id=?", task,
        )
        assertNotEquals(reminder, next["id"])
        assertNull(next["email_status"])
        assertNull(next["email_delivery_id"])
        assertEquals(false, next["email_finalized"])
        assertEquals(1, db.queryForObject(
            "SELECT count(*) FROM task_event_outbox WHERE reminder_id=? AND kind='REMINDER_SCHEDULED'",
            Int::class.java, next["id"],
        ))
    }

    @Test
    fun `a permission change committed while waiting for the row lock vetoes authorization`() {
        db.dataSource!!.connection.use { lock ->
            lock.autoCommit = false
            val pid = lock.prepareStatement("SELECT pg_backend_pid() FROM task_reminders WHERE id=? FOR UPDATE").use { q ->
                q.setObject(1, reminder)
                q.executeQuery().use { r -> assertTrue(r.next()); r.getInt(1) }
            }
            val response = CompletableFuture.supplyAsync { authorize() }
            try {
                await().atMost(5, TimeUnit.SECONDS).until {
                    db.queryForObject(
                        "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ?=ANY(pg_blocking_pids(pid)))",
                        Boolean::class.java, pid,
                    )!!
                }
                db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", owner)
            } finally {
                lock.rollback()
            }
            decision("DEFER", response.get(8, TimeUnit.SECONDS))
            assertNull(status())
        }
    }

    @Test
    fun `a long lock wait fails without disclosing content or exhausting the service HTTP timeout`() {
        db.dataSource!!.connection.use { lock ->
            lock.autoCommit = false
            lock.prepareStatement("SELECT id FROM task_reminders WHERE id=? FOR UPDATE").use { q ->
                q.setObject(1, reminder)
                q.executeQuery().use { assertTrue(it.next()) }
            }
            try {
                val response = request("POST", "$path/authorize", authorization(), timeout = Duration.ofSeconds(5))
                assertEquals(503, response.statusCode())
                assertTrue(response.body().isEmpty())
            } finally {
                lock.rollback()
            }
        }
        assertNull(status())
        ready()
    }
}
