package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.insertFixture
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.URLEncoder
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
class TaskPageApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var repository: TaskRepository
    @Autowired private lateinit var db: JdbcTemplate
    private val http = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val owner by lazy { Actor() }
    private val day = LocalDate.of(2030, 4, 5)
    private val base = Instant.parse("2030-04-05T15:00:00.123456Z")

    private inner class Actor {
        private val token = taskBearer(port)
        val id: UUID = UUID.fromString(call("users/me").path("id").asString())

        fun call(path: String, status: Int = 200, method: String = "GET"): JsonNode {
            val request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/$path"))
                .header("Authorization", "Bearer $token")
                .method(method, HttpRequest.BodyPublishers.noBody()).build()
            val response = http.send(request, HttpResponse.BodyHandlers.ofString())
            assertEquals(status, response.statusCode(), "$method $path")
            return json.readTree(response.body().ifEmpty { "null" })
        }

        fun page(query: String, cursor: String? = null, status: Int = 200): JsonNode {
            val resume = cursor?.let { "&cursor=${encode(it)}" }.orEmpty()
            return call("tasks/page?$query$resume", status)
        }

        fun task(
            micros: Long,
            taskId: UUID = UUID.randomUUID(),
            plan: Plan = Plan(),
            title: String = "Nota",
            description: String? = null,
        ): UUID {
            val task = createTask(taskId, title, description, id, base.plusNanos(micros * 1_000))
            task.changePlan(plan)
            return repository.insertFixture(task)
        }
    }

    private fun encode(value: String) = URLEncoder.encode(value, Charsets.UTF_8)

    private fun JsonNode.expect(vararg ids: UUID, more: Boolean = false) {
        assertTrue(path("items").isArray)
        assertEquals(ids.toList(), path("items").toList().map { UUID.fromString(it.path("id").asString()) })
        assertTrue(path("hasMore").isBoolean)
        assertEquals(more, path("hasMore").asBoolean())
        val next = path("nextCursor")
        if (more) assertTrue(next.isString && next.asString().isNotBlank())
        else assertTrue(next.isMissingNode || next.isNull)
    }

    @Test
    fun `counters match the agenda for past today future and unscheduled work`() {
        val dates = listOf(day.minusDays(1), day, day.plusDays(1), null)
        for ((i, date) in dates.withIndex()) {
            owner.task(i.toLong(), plan = Plan(priority = Priority.HIGH, dueDate = date))
            val completed = owner.task(i + 4L, plan = Plan(priority = Priority.LOW, dueDate = date))
            owner.call("tasks/$completed/complete", 204, "PATCH")
        }
        owner.task(8, plan = Plan(dueDate = day))
        val deleted = owner.task(9, plan = Plan(dueDate = day))
        owner.call("tasks/$deleted", 204, "DELETE")
        val counts = owner.call("tasks/counters?day=$day")
        val agenda = owner.page("agenda=$day").path("items").size()
        assertEquals(5, agenda)
        assertEquals(agenda, counts.path("today").asInt())
        assertEquals(9, counts.path("total").asInt())
        assertEquals(5, counts.path("pending").asInt())
        assertEquals(4, counts.path("completed").asInt())
        assertEquals(1, counts.path("upcoming").asInt())
        assertEquals(1, counts.path("overdue").asInt())
        assertEquals(1, counts.path("trash").asInt())
        assertEquals(1, counts.path("priorities").path("NORMAL").asInt())
        assertEquals(4, counts.path("priorities").path("LOW").asInt())
        assertEquals(4, counts.path("priorities").path("HIGH").asInt())
        val empty = owner.call("tasks/counters?day=$day&unassigned=true&q=NoExiste")
        assertEquals(0, empty.path("total").asInt())
        assertEquals(0, empty.path("today").asInt())
        assertEquals(0, empty.path("priorities").path("NORMAL").asInt())
    }

    @Test
    fun `a newer insert cannot shift a cursor between equal creation times in PostgreSQL UUID order`() {
        val high = owner.task(0, UUID(Long.MIN_VALUE, owner.id.leastSignificantBits))
        val older = owner.task(-1)
        val low = owner.task(0, UUID(0, owner.id.leastSignificantBits))
        val newest = owner.task(1)
        val first = owner.page("size=2")
        first.expect(newest, low, more = true)
        val original = owner.page("size=2&page=1")
        original.expect(high, older)
        owner.page("size=2&page=2").expect()

        owner.task(2)
        val resumed = owner.page("size=2&page=0", first.path("nextCursor").asString())
        resumed.expect(high, older)
        assertEquals(original.path("items"), resumed.path("items"))
    }

    @Test
    fun `after continues by ascending due date then descending creation time and ascending UUID`() {
        val tomorrow = Plan(dueDate = day.plusDays(1))
        val later = owner.task(5, plan = Plan(dueDate = day.plusDays(2)))
        val older = owner.task(-1, plan = tomorrow)
        val high = owner.task(0, UUID(Long.MIN_VALUE, owner.id.leastSignificantBits), tomorrow)
        val low = owner.task(0, UUID(0, owner.id.leastSignificantBits), tomorrow)
        owner.task(4, plan = Plan(dueDate = day))
        owner.task(6)

        val query = "after=$day&size=1"
        val expected = listOf(low, high, older, later)
        var cursor: String? = null
        for ((index, id) in expected.withIndex()) {
            val page = owner.page(query, cursor)
            page.expect(id, more = index < expected.lastIndex)
            assertEquals(owner.page("$query&page=$index").path("items"), page.path("items"))
            if (index < expected.lastIndex) cursor = page.path("nextCursor").asString()
        }
        assertEquals(expected.size, owner.call("tasks/counters?day=$day&after=$day").path("upcoming").asInt())
    }

    @Test
    fun `page and counters merge private and shared tasks once and recheck access on continuation`() {
        val guest = Actor()
        val project = UUID.randomUUID()
        db.update(
            "INSERT INTO projects(id,owner_id,name,color,icon) VALUES (?,?,'Proyecto','#123456','folder')",
            project, owner.id,
        )
        // Exercise both visibility paths for the same task, even if the owner also has a membership.
        db.update(
            "INSERT INTO project_members(project_id,user_id,role) VALUES (?,?,'VIEWER'),(?,?,'VIEWER')",
            project, guest.id, project, owner.id,
        )
        val shared = Plan(projectId = project, tags = setOf("viaje"), category = "Ruta")
        val hidden = owner.task(4)
        val top = owner.task(3, plan = shared)
        val own = guest.task(2)
        val bottom = owner.task(1, plan = shared)
        val last = guest.task(0)

        owner.page("size=3").expect(hidden, top, bottom)
        assertEquals(3, owner.call("tasks/counters?day=$day").path("total").asInt())
        assertEquals(3, owner.call("tasks/counters?day=$day&q=Nota").path("total").asInt())
        assertEquals(2, owner.call("tasks/counters?day=$day&tag=viaje").path("total").asInt())
        assertEquals(listOf(hidden, top, bottom), owner.call("tasks?size=3").toList().map {
            UUID.fromString(it.path("id").asString())
        })
        val first = guest.page("size=2")
        first.expect(top, own, more = true)
        assertEquals(listOf(false, true), first.path("items").toList().map { it.path("editable").asBoolean() })
        val permissions = first.path("items").toList().map { it.path("capabilities") }
        assertEquals(listOf(false, true), permissions.map { it.path("edit").asBoolean() })
        assertEquals(listOf(false, true), permissions.map { it.path("reassign").asBoolean() })
        assertEquals(first.path("items")[0], guest.call("tasks/$top/plan").path("task"))
        val cursor = first.path("nextCursor").asString()
        guest.page("size=2", cursor).expect(bottom, last)
        assertEquals(4, guest.call("tasks/counters?day=$day").path("total").asInt())
        assertEquals(4, guest.call("tasks/counters?day=$day&q=Nota").path("total").asInt())
        assertEquals(2, guest.call("tasks/counters?day=$day&category=Ruta").path("total").asInt())
        assertEquals(2, guest.call("tasks/counters?day=$day&unassigned=true&q=Nota").path("total").asInt())

        owner.call("projects/$project/members/${guest.id}", 204, "DELETE")
        guest.page("size=2", cursor).expect(last)
        assertEquals(listOf(own, last), guest.call("tasks?size=3").toList().map {
            UUID.fromString(it.path("id").asString())
        })
        assertEquals(2, guest.call("tasks/counters?day=$day").path("total").asInt())
        assertEquals(0, guest.call("tasks/counters?day=$day&tag=viaje").path("total").asInt())
        assertEquals(0, guest.call("tasks/counters?day=$day&projectId=$project&q=Nota").path("total").asInt())
    }

    @Test
    fun `cursors reject malformed or altered values and changes to actor filters trash size or offset`() {
        val older = owner.task(1)
        val newer = owner.task(2)
        val query = "q=Nota&size=1"
        val first = owner.page(query)
        first.expect(newer, more = true)
        val cursor = first.path("nextCursor").asString()
        owner.page(query, cursor).expect(older)
        val middle = cursor.length / 2
        val changed = cursor.replaceRange(middle, middle + 1, if (cursor[middle] == 'A') "B" else "A")
        for (invalid in listOf("", "invalid cursor!", "YWJj", "a".repeat(129), "$cursor=")) {
            owner.page(query, invalid, 400)
        }
        owner.page(query, changed, 400)
        Actor().page(query, cursor, 400)
        owner.page("q=Nota&size=2", cursor, 400)
        owner.page("q=Otro&size=1", cursor, 400)
        for (extra in listOf(
            "page=1", "trash=true", "priority=NORMAL", "category=Casa", "tag=web", "status=PENDING",
            "dueBefore=$day", "agenda=$day", "after=$day", "on=$day", "projectId=${UUID.randomUUID()}", "unassigned=true",
        )) owner.page("$query&$extra", cursor, 400)
    }

    @Test
    fun `a numbered page yields a cursor that survives deletion of its boundary and keeps filters`() {
        val plan = Plan(tags = setOf("web"))
        val last = owner.task(1, plan = plan)
        owner.task(2)
        val middle = owner.task(3, plan = plan)
        owner.task(4, plan = plan)
        val filter = "unassigned=true&tag=web&agenda=$day&size=1"
        val second = owner.page("$filter&page=1")
        second.expect(middle, more = true)
        owner.call("tasks/$middle", 204, "DELETE")
        owner.page(filter, second.path("nextCursor").asString()).expect(last)
    }

    @Test
    fun `literal wildcard escape and field boundaries match in lists calendar and statistics`() {
        val title = "Alfa!%_\\"
        val first = owner.task(1, title = title, description = "beta", plan = Plan(dueDate = day))
        owner.task(2, title = "Alfa!xA\\", description = "beta", plan = Plan(dueDate = day))
        val literal = "q=" + encode("$title BETA")
        owner.page(literal).expect(first)
        owner.page("q=" + encode("!%")).expect(first)
        assertEquals(1, owner.call("tasks/month?day=$day&$literal").path(day.toString()).asInt())
        assertEquals(1, owner.call("tasks/stats?$literal").path("total").asInt())
    }

    @Test
    fun `case insensitive search keeps percent underscore and backslash literal across fields and trash`() {
        val title = owner.task(5, title = "Oferta 75%")
        val description = owner.task(4, description = "OFERTA pieza_A")
        val category = owner.task(3, plan = Plan(category = "Oferta fiscal"))
        val tag = owner.task(2, plan = Plan(tags = setOf("otra", "oferta ca\\ja")))
        owner.task(1, title = "75X piezaXA caja")
        for ((term, id) in listOf("75%" to title, "PIEZA_a" to description, "FISCAL" to category, "Ca\\Ja" to tag)) {
            val filter = "q=${encode(term)}"
            owner.page(filter).expect(id)
            assertEquals(1, owner.call("tasks/counters?day=$day&$filter").path("total").asInt(), term)
        }
        owner.call("tasks/$category", 204, "DELETE")
        owner.call("tasks/$tag", 204, "DELETE")
        val query = "q=oFeRta&size=1&trash=true"
        val first = owner.page(query)
        first.expect(category, more = true)
        owner.page(query, first.path("nextCursor").asString()).expect(tag)
        owner.page("q=oFeRta").expect(title, description)
        val counts = owner.call("tasks/counters?day=$day&q=oFeRta")
        assertEquals(2, counts.path("total").asInt())
        assertEquals(2, counts.path("trash").asInt())
    }
}
