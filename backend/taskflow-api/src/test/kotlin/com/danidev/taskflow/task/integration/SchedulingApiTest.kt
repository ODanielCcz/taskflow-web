package com.danidev.taskflow.task.integration

import com.danidev.taskflow.notification.application.port.output.CurrentReminder
import com.danidev.taskflow.task.api.Receipt
import com.danidev.taskflow.task.api.ReminderReceipts
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
class SchedulingApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    private val client = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val token by lazy { taskBearer(port) }

    private fun send(method: String, path: String, body: String? = null, key: UUID? = null, access: String = token) =
        client.sendAsync(
            HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/tasks$path"))
                .header("Authorization", "Bearer $access")
                .header("Content-Type", "application/json")
                .apply { if (key != null) header("Idempotency-Key", key.toString()) }
                .method(method, body?.let { HttpRequest.BodyPublishers.ofString(it) } ?: HttpRequest.BodyPublishers.noBody()).build(),
            HttpResponse.BodyHandlers.ofString(),
        )

    private fun call(method: String, path: String, status: Int, body: String? = null, access: String = token): tools.jackson.databind.JsonNode {
        val res = send(method, path, body, access = access).join()
        assertEquals(status, res.statusCode(), "$method $path ${res.body()}")
        return json.readTree(res.body().ifEmpty { "{}" })
    }

    private fun create(plan: String = "{}") = call("POST", "", 201, """{"title":"Riego","plan":$plan}""")["id"].asString()
    private fun pending() = call("GET", "/page?status=PENDING", 200)["items"].single()

    @Test
    fun `concurrent retries create one task and reject a different payload for the same user and key`() {
        val key = UUID.randomUUID()
        val content = """{"title":"Sin conexión"}"""
        val results = List(3) { send("POST", "", content, key) }.map { it.join() }
        assertEquals(listOf(201, 201, 201), results.map { it.statusCode() })
        assertEquals(1, results.map { it.body() }.distinct().size)
        assertEquals(409, send("POST", "", """{"title":"Otro"}""", key).join().statusCode())
        assertEquals(201, send("POST", "", content, key, taskBearer(port)).join().statusCode())
        assertEquals("Sin conexión", pending()["title"].asString())
    }

    @Test
    fun `only one successor is created and monthly repetitions keep the original day after February`() {
        val id = create("""{"dueDate":"2028-01-31","recurrence":"MONTHLY","priority":"HIGH","tags":["casa"]}""")
        val results = List(2) { send("PATCH", "/$id/complete") }.map { it.join().statusCode() }
        assertEquals(listOf(204, 409), results.sorted())
        assertEquals(1, db.queryForObject(
            "SELECT count(*) FROM task_event_outbox WHERE task_id=? AND kind='TASK_COMPLETED'",
            Int::class.java, UUID.fromString(id),
        ))
        val feb = pending()
        assertEquals("2028-02-29", feb["dueDate"].asString())
        assertEquals("HIGH", feb["priority"].asString())
        assertEquals("casa", feb["tags"].single().asString())
        call("PATCH", "/${feb["id"].asString()}/complete", 204)
        assertEquals("2028-03-31", pending()["dueDate"].asString())
    }

    @Test
    fun `rescheduling requires the current version and preserves the rest of the plan`() {
        call("POST", "", 400, """{"title":"No date","plan":{"recurrence":"DAILY"}}""")
        val id = create("""{"dueDate":"2030-04-18","recurrence":"WEEKLY","category":"Jardín"}""")
        val path = "/$id/due-date"
        val move = """{"dueDate":"2030-04-21","expectedVersion":1}"""
        call("PATCH", path, 404, move, taskBearer(port))
        call("PATCH", path, 204, move)
        call("PATCH", path, 409, move)
        call("PATCH", path, 400, """{"dueDate":null,"expectedVersion":2}""")
        val row = pending()
        assertEquals(2, row["version"].asInt())
        assertEquals("Jardín", row["category"].asString())
        call("PATCH", "/$id/complete", 204)
        assertEquals("2030-04-28", pending()["dueDate"].asString())
    }

    @Test
    fun `moving a date keeps the wall clock across daylight saving and invalidates stale cancellations`() {
        val sunday = LocalDate.of(2040, 3, 1).with(TemporalAdjusters.lastInMonth(DayOfWeek.SUNDAY))
        val saturday = sunday.minusDays(1)
        val id = create("""{"dueDate":"$saturday"}""")
        val zone = "Europe/Berlin"
        call("PUT", "/$id/reminder", 400, """{"localTime":"${sunday}T02:30","timeZone":"$zone"}""")
        call("PUT", "/$id/reminder", 204, """{"localTime":"${saturday}T10:30","timeZone":"$zone"}""")
        val original = call("GET", "/reminders", 200).single()
        assertEquals("${saturday}T09:30:00Z", original["remindAt"].asString())
        call("PATCH", "/$id/due-date", 204, """{"dueDate":"$sunday","expectedVersion":1}""")
        val shifted = call("GET", "/reminders", 200).single()
        assertEquals("${sunday}T08:30:00Z", shifted["remindAt"].asString())
        call("DELETE", "/reminders/${original["id"].asString()}", 404)
        call("PATCH", "/$id/due-date", 204, """{"dueDate":null,"expectedVersion":2}""")
        assertTrue(call("GET", "/reminders", 200).isEmpty)
    }

    @Test
    fun `trash and restore leave a reminder cancelled and daily completion advances across years`() {
        val id = create("""{"dueDate":"2039-12-31","recurrence":"DAILY"}""")
        call("PUT", "/$id/reminder", 204, """{"localTime":"2039-12-31T12:00","timeZone":"UTC"}""")
        call("DELETE", "/$id", 204)
        call("POST", "/$id/restore", 204)
        assertTrue(call("GET", "/reminders", 200).isEmpty)
        call("PATCH", "/$id/complete", 204)
        assertEquals("2040-01-01", pending()["dueDate"].asString())
    }

    @Test
    @Transactional
    fun `only current eligible content is available and a sent receipt cannot be reclaimed`(
        @Autowired current: CurrentReminder,
        @Autowired receipts: ReminderReceipts,
    ) {
        val id = UUID.fromString(create())
        val user = db.queryForObject("SELECT owner_id FROM tasks WHERE id=?", UUID::class.java, id)!!
        val alert = UUID.randomUUID()
        db.update(
            """INSERT INTO task_reminders(id, task_id, user_id, remind_at, time_zone)
               VALUES (?,?,?,now()-interval '2 minutes','UTC')""", alert, id, user,
        )
        db.update("INSERT INTO user_preferences(user_id,email_notifications) VALUES (?,true)", user)
        assertNull(current.lookup(alert))
        db.update("UPDATE users SET verified=true WHERE id=?", user)
        db.update("UPDATE task_reminders SET remind_at=now()-interval '16 minutes' WHERE id=?", alert)
        assertNull(current.lookup(alert))
        db.update("UPDATE task_reminders SET remind_at=now()-interval '1 minute' WHERE id=?", alert)
        assertEquals("Riego", current.lookup(alert)?.title)
        assertTrue(receipts.start(alert, retry = false))
        assertFalse(receipts.start(alert, retry = false))
        db.update("UPDATE user_preferences SET email_notifications=false WHERE user_id=?", user)
        assertNull(current.lookup(alert))
        db.update("UPDATE user_preferences SET email_notifications=true WHERE user_id=?", user)
        assertEquals("Riego", current.lookup(alert)?.title)
        receipts.resolve(alert, Receipt.SENT)
        assertEquals("SENT", db.queryForObject("SELECT email_status FROM task_reminders WHERE id=?", String::class.java, alert))
        assertFalse(receipts.start(alert, retry = true))
    }

    @Test
    fun `reminders are private replaceable and cancelled when the task is completed`() {
        val id = create()
        val other = taskBearer(port)
        val tomorrow = LocalDate.now().plusDays(1)
        val body = """{"localTime":"${tomorrow}T10:45","timeZone":"America/Mexico_City"}"""
        call("PUT", "/$id/reminder", 404, body, other)
        call("PUT", "/$id/reminder", 400, body.replace("America/Mexico_City", "No/SuchZone"))
        call("PUT", "/$id/reminder", 400, body.replace("America/Mexico_City", "SystemV/EST5EDT"))
        call("PUT", "/$id/reminder", 400, body.replace(tomorrow.toString(), "2001-01-01"))
        call("PUT", "/$id/reminder", 204, body)
        val first = call("GET", "/reminders", 200).single()
        assertEquals(id, first["taskId"].asString())
        assertFalse(first["due"].asBoolean())
        assertTrue(call("GET", "/reminders", 200, access = other).isEmpty)
        call("PUT", "/$id/reminder", 204, body.replace("10:45", "11:45"))
        call("DELETE", "/reminders/${first["id"].asString()}", 404)
        val newId = call("GET", "/reminders", 200).single()["id"].asString()
        call("DELETE", "/reminders/$newId", 404, access = other)
        db.update("UPDATE task_reminders SET remind_at=now()-interval '1 minute' WHERE id=?", UUID.fromString(newId))
        assertTrue(call("GET", "/reminders", 200).single()["due"].asBoolean())
        call("DELETE", "/reminders/$newId", 204)
        call("PUT", "/$id/reminder", 204, body)
        call("PATCH", "/$id/complete", 204)
        assertTrue(call("GET", "/reminders", 200).isEmpty)
        call("PUT", "/$id/reminder", 409, body)
    }
}
