package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.domain.Plan
import com.danidev.taskflow.task.domain.Priority
import com.danidev.taskflow.task.domain.TaskStatus
import com.danidev.taskflow.task.fixture.createTask
import com.danidev.taskflow.task.fixture.insertFixture
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.jdbc.core.JdbcTemplate
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.*
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.*

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = ["spring.datasource.url=jdbc:tc:taskflowpg:17-bookworm:///pagination", "server.address=127.0.0.1"])
class PostgresTaskTest {
    @Autowired private lateinit var repository: TaskRepository
    @Autowired private lateinit var jdbc: JdbcTemplate
    @LocalServerPort private var port = 0

    private val bearer by lazy { taskBearer(port) }
    private val ownerId by lazy {
        val request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/users/me"))
            .header("Authorization", "Bearer $bearer").build()
        val response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString())
        assertEquals(200, response.statusCode())
        UUID.fromString(JsonMapper().readTree(response.body()).path("id").asString())
    }

    private fun get(query: String): HttpResponse<String> {
        val uri = URI.create("http://127.0.0.1:$port/api/tasks?$query")
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(uri).header("Authorization", "Bearer $bearer").GET().build(),
            HttpResponse.BodyHandlers.ofString())
    }

    @Test
    fun `Flyway migrated PostgreSQL and writes are committed`() {
        assertTrue(jdbc.queryForObject("select version()", String::class.java)!!.startsWith("PostgreSQL 17"))
        assertEquals(true, jdbc.queryForObject("select success from flyway_schema_history where version='1'", Boolean::class.java))
        val task = createTask(ownerId = ownerId)
        repository.insertFixture(task)
        try {
            assertEquals(task.title, jdbc.queryForObject("select title from tasks where id=?", String::class.java, task.id))
        } finally { repository.deleteById(task.id, ownerId) }
    }

    @Test
    fun `a new creation never updates an existing task even for the same owner and version`() {
        val original = createTask(ownerId = ownerId)
        val key = UUID.randomUUID()
        repository.create(ownerId, null, null) { original }
        try {
            assertThrows<org.springframework.dao.DuplicateKeyException> {
                repository.create(ownerId, null, key) { createTask(original.id, "Collision", ownerId = it) }
            }
            assertEquals(original.title, repository.readById(original.id, ownerId)?.title)
            assertEquals(0, jdbc.queryForObject(
                "SELECT count(*) FROM task_creations WHERE actor_id=? AND request_key=?", Int::class.java, ownerId, key,
            ))
        } finally { repository.deleteById(original.id, ownerId) }
    }

    @Test
    fun `filter precedes pagination and UUID breaks ties`() {
        val first = createTask(ownerId = ownerId, id = UUID(0, 1))
        val second = createTask(ownerId = ownerId, id = UUID(Long.MIN_VALUE, 1))
        val newer = createTask(ownerId = ownerId, createdAt = Instant.parse("2030-01-01T00:00:00Z")).apply { complete() }
        val tasks = listOf(second, newer, first)
        try {
            tasks.forEach(repository::insertFixture)
            val json = JsonMapper()
            for ((page, task) in listOf(first, second).withIndex()) {
                val response = get("status=PENDING&page=$page&size=1")
                assertEquals(200, response.statusCode())
                assertEquals(task.id.toString(), json.readTree(response.body()).single().path("id").asString())
            }
            assertEquals("[]", get("status=PENDING&page=2&size=1").body())
            assertEquals(newer.id, repository.search(ownerId, null, 0, 1).single().id)
        } finally { tasks.forEach { repository.deleteById(it.id, ownerId) } }
    }

    @Test
    fun `bad page and size return 400`() {
        for (query in listOf("page=-1", "size=0", "size=101", "page=2147483647&size=2")) {
            assertEquals(400, get(query).statusCode(), query)
        }
    }

    @Test
    fun `an exception rolls back writes in update`() {
        val task = createTask(ownerId = ownerId)
        repository.insertFixture(task)
        try {
            assertThrows<IllegalStateException> {
                repository.update(task.id, ownerId) {
                    jdbc.update("update tasks set title='Temporary' where id=?", task.id)
                    error("rollback")
                }
            }
            assertEquals(task.title, repository.readById(task.id, ownerId)?.title)
        } finally { repository.deleteById(task.id, ownerId) }
    }

    @Test
    fun `concurrent edits preserve both changes`() {
        val task = createTask(ownerId = ownerId)
        repository.insertFixture(task)
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        try {
            val first = pool.submit {
                repository.update(task.id, ownerId) {
                    entered.countDown()
                    check(release.await(10, TimeUnit.SECONDS))
                    it.rename("Updated")
                }
            }
            assertTrue(entered.await(10, TimeUnit.SECONDS))
            val second = pool.submit { repository.update(task.id, ownerId) { it.complete() } }
            assertThrows<TimeoutException> { second.get(250, TimeUnit.MILLISECONDS) }
            release.countDown()
            first.get(10, TimeUnit.SECONDS)
            second.get(10, TimeUnit.SECONDS)
            val result = requireNotNull(repository.readById(task.id, ownerId))
            assertEquals("Updated", result.title)
            assertEquals(TaskStatus.COMPLETED, result.status)
        } finally {
            release.countDown()
            pool.shutdownNow()
            repository.deleteById(task.id, ownerId)
        }
    }

    @Test
    fun `saving a task cannot transfer its owner`() {
        val task = createTask(ownerId = ownerId)
        val otherToken = taskBearer(port)
        val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/users/me"))
            .header("Authorization", "Bearer $otherToken").build()
        val other = UUID.fromString(JsonMapper().readTree(
            HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString()).body()
        ).path("id").asString())
        repository.insertFixture(task)
        try {
            repository.update(task.id, ownerId) { it.rename("My change") }
            assertThrows<org.springframework.dao.DataIntegrityViolationException> {
                repository.insertFixture(createTask(id = task.id, ownerId = other))
            }
            assertNull(repository.readById(task.id, other))
            assertEquals("My change", repository.readById(task.id, ownerId)?.title)
        } finally {
            repository.deleteById(task.id, ownerId)
        }
    }

    @Test
    fun `repository preserves instants dates and PostgreSQL text arrays including special characters`() {
        val created = Instant.parse("2026-03-29T00:59:59.123456Z")
        val task = createTask(ownerId = ownerId, createdAt = created, description = null)
        val plan = Plan(Priority.HIGH, LocalDate.of(2028, 2, 29), "Diseño", setOf("a\\b", "a\"b", "{x}", "NULL", "🎨"))
        task.changePlan(plan)
        repository.insertFixture(task)
        val persisted = requireNotNull(repository.readById(task.id, ownerId))
        assertEquals(created, persisted.createdAt)
        assertNull(persisted.description)
        assertEquals(plan, persisted.plan)
        repository.update(task.id, ownerId) { it.changePlan(Plan()) }
        assertEquals(Plan(), repository.search(ownerId, null, 0, 10).single().plan)
        assertEquals(created, repository.search(ownerId, null, 0, 10).single().createdAt)
    }

    @Test
    fun `deletion hides tasks on every read path and a stale write cannot restore them`() {
        val task = createTask(ownerId = ownerId)
        repository.insertFixture(task)
        assertTrue(repository.deleteById(task.id, ownerId))
        assertFalse(repository.deleteById(task.id, ownerId))
        assertNull(repository.readById(task.id, ownerId))
        assertTrue(repository.search(ownerId, null, 0, 10).isEmpty())
        assertTrue(repository.search(ownerId, TaskStatus.PENDING, 0, 10).isEmpty())
        assertThrows<TaskNotFoundException> {
            repository.update(task.id, ownerId) { it.rename("Too late") }
        }
        assertThrows<org.springframework.dao.DataIntegrityViolationException> { repository.insertFixture(task) }
        assertNull(repository.readById(task.id, ownerId))
    }
}
