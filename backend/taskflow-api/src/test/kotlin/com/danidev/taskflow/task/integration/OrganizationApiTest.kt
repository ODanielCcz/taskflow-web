package com.danidev.taskflow.task.integration

import com.danidev.taskflow.task.application.organization.collaboration.CollaborationRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.core.io.support.PathMatchingResourcePatternResolver
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.CompletableFuture

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
class OrganizationApiTest {
    @LocalServerPort private var port = 0
    @Autowired private lateinit var db: JdbcTemplate
    private val json = JsonMapper()
    private val http = HttpClient.newHttpClient()

    private inner class Person(verified: Boolean = true, val email: String = "${UUID.randomUUID()}@example.org") {
        private val password = UUID.randomUUID().toString()
        private val token = taskBearer(port, email, password)
        val id = get("users/me").path("id").asString()

        init {
            if (verified) verify()
        }

        fun closeAccount() = call("DELETE", "users/me", 204, """{"currentPassword":"$password"}""")

        fun verify() {
            db.update("UPDATE users SET verified=true WHERE id=?", UUID.fromString(id))
        }

        fun call(method: String, route: String, expected: Int, data: String? = null, alternative: Int? = null): JsonNode {
            val request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/$route"))
                .header("Authorization", "Bearer $token")
                .header("Content-Type", "application/json")
            val body = data?.let(HttpRequest.BodyPublishers::ofString) ?: HttpRequest.BodyPublishers.noBody()
            val response = http.send(request.method(method, body).build(), HttpResponse.BodyHandlers.ofString())
            val status = response.statusCode()
            if (status != alternative) assertEquals(expected, status, "$method $route")
            if (status == 204) assertTrue(response.body().isEmpty())
            val result = json.readTree(response.body().ifEmpty { "null" })
            if (status >= 400) {
                assertEquals(status, result.path("status").asInt())
                assertTrue(result.path("detail").asString().isNotBlank())
            }
            if (status == 201) {
                val resource = result.path("id").asString()
                val collection = if (route.endsWith("/invitations")) "invitations" else route
                assertEquals("/api/$collection/$resource", response.headers().firstValue("location").orElseThrow())
            }
            return result
        }

        fun get(path: String) = call("GET", path, 200)
        fun post(path: String, body: String) = call("POST", path, 201, body).path("id").asString()
        fun project() = post("projects", """{"name":"  Diseño ","color":"#124Af8","icon":"book"}""")
        fun invite(id: String, person: Person, role: String = "VIEWER") = post(
            "projects/$id/invitations", """{"email":" ${person.email.uppercase()} ","role":"$role"}""",
        )
        fun accept(id: String) = call("POST", "invitations/$id/accept", 204)
        fun activity(filter: String = "") = get("activity$filter").path("items")
    }

    @Test
    @Transactional
    fun `V8 preserves existing tasks and seeds tags from the active list and the trash`() {
        // Isolate the historical schema on this transaction's connection. Spring rolls back the schema too.
        db.execute("CREATE SCHEMA legacy_organization")
        db.execute("SET LOCAL search_path TO legacy_organization")
        val migrations = PathMatchingResourcePatternResolver()
        fun migrate(version: Int) {
            val script = migrations.getResources("classpath:db/migration/V${version}__*.sql").single()
            db.execute(script.getContentAsString(Charsets.UTF_8))
        }
        for (version in 1..7) migrate(version)
        val owner = UUID.randomUUID()
        db.update(
            """INSERT INTO users(id, name, email, password_hash, status, created_at)
               VALUES (?, 'Ana', 'legacy@example.org', 'unused', 'ACTIVE', now())""",
            owner,
        )
        db.update(
            """INSERT INTO tasks(id, title, status, created_at, owner_id, tags, deleted_at)
               VALUES (gen_random_uuid(), 'Activa', 'PENDING', now(), ?, ARRAY['app', 'web'], NULL),
                      (gen_random_uuid(), 'Papelera', 'COMPLETED', now(), ?, ARRAY['APP', 'web'], now())""",
            owner, owner,
        )
        migrate(8)
        assertEquals(2, db.queryForObject(
            "SELECT count(*) FROM tasks WHERE owner_id=? AND project_id IS NULL", Int::class.java, owner,
        ))
        val names = db.queryForList("SELECT name FROM task_tags WHERE owner_id=?", String::class.java, owner)
        assertEquals(setOf("app", "APP", "web"), names.toSet())
        assertEquals(0, db.queryForObject("SELECT count(*) FROM project_activity", Int::class.java))
    }

    @Test
    fun `creation updates and archiving keep counters and reject conflicting names and invalid fields`() {
        val owner = Person()
        val project = owner.project()
        val other = Person()
        other.project()
        val first = owner.get("projects").single()
        assertEquals("Diseño", first.path("name").asString())
        assertEquals("#124AF8", first.path("color").asString())
        assertEquals("book", first.path("icon").asString())
        assertEquals("OWNER", first.path("role").asString())
        assertEquals(owner.id, first.path("ownerId").asString())
        assertFalse(first.path("archived").asBoolean())
        assertEquals(0, first.path("total").asInt())
        assertEquals(0, first.path("completed").asInt())
        owner.call("POST", "projects", 409, """{"name":"DISEÑO"}""")
        for (invalid in listOf(
            """{"name":" "}""", """{"name":"a\u0000b"}""", """{"name":"${"a".repeat(81)}"}""",
            """{"name":"bad","color":"var(--bad)"}""", """{"name":"bad","icon":"../file"}""",
        )) owner.call("POST", "projects", 400, invalid)

        val update = """{"name":"Música","color":"#0EA5E9","icon":"music","archived":true}"""
        other.call("PUT", "projects/$project", 404, update)
        val task = task(owner, project)
        owner.call("PATCH", "tasks/$task/complete", 204)
        owner.call("PUT", "projects/$project", 204, update)
        val archived = owner.get("projects").single()
        assertTrue(archived.path("archived").asBoolean())
        assertEquals("Música", archived.path("name").asString())
        assertEquals(1, archived.path("total").asInt())
        assertEquals(1, archived.path("completed").asInt())
        owner.call("POST", "projects/$project/invitations", 409, """{"email":"${other.email}","role":"EDITOR"}""")
        owner.call("PUT", "projects/$project", 204, update.replace("true", "false"))
        assertFalse(owner.get("projects").single().path("archived").asBoolean())
        val events = owner.activity("?projectId=$project").toList().map { it.path("event").asString() }
        assertTrue(events.containsAll(listOf("PROJECT_CREATED", "PROJECT_ARCHIVED", "PROJECT_RESTORED")))
        assertTrue(other.activity("?projectId=$project").isEmpty)
    }

    @Test
    fun `only the verified recipient can join and only the owner manages access`() {
        val owner = Person()
        val project = owner.project()
        val guest = Person(verified = false)
        val other = Person()
        val invitations = "projects/$project/invitations"
        val members = "projects/$project/members"
        owner.call("POST", invitations, 400, """{"email":"invalid","role":"EDITOR"}""")
        owner.call("POST", invitations, 400, """{"email":"${guest.email}","role":"OWNER"}""")
        owner.call("POST", invitations, 409, """{"email":"${owner.email}","role":"EDITOR"}""")
        val invitation = owner.invite(project, guest)
        owner.call("POST", invitations, 409, """{"email":"${guest.email}","role":"EDITOR"}""")
        val pending = owner.get(invitations).single()
        assertEquals(guest.email, pending.path("email").asString())
        assertTrue(Instant.parse(pending.path("expiresAt").asString()).isAfter(Instant.now()))
        assertTrue(guest.get("invitations").isEmpty)
        guest.call("POST", "invitations/$invitation/accept", 404)
        other.call("POST", "invitations/$invitation/accept", 404)
        other.call("DELETE", "invitations/$invitation", 404)
        assertTrue(other.get("invitations").isEmpty)
        guest.verify()
        val received = guest.get("invitations").single()
        assertEquals(project, received.path("projectId").asString())
        assertEquals("Diseño", received.path("projectName").asString())
        assertEquals("Ana", received.path("ownerName").asString())
        guest.accept(invitation)
        guest.call("POST", "invitations/$invitation/accept", 404)
        assertTrue(owner.get(invitations).isEmpty)
        assertTrue(guest.get("invitations").isEmpty)
        val viewer = guest.get("projects").single()
        assertEquals("VIEWER", viewer.path("role").asString())
        assertTrue(viewer.path("capabilities").path("createTask").isBoolean)
        assertFalse(viewer.path("capabilities").path("createTask").asBoolean())
        assertTrue(owner.get("projects").single().path("capabilities").path("manageMembers").asBoolean())
        val team = guest.get(members).toList().associateBy { it.path("id").asString() }
        assertEquals(setOf(owner.id, guest.id), team.keys)
        assertTrue(team.getValue(guest.id).path("capabilities").path("leave").asBoolean())
        assertFalse(team.getValue(owner.id).path("capabilities").path("manage").asBoolean())
        val colleague = owner.get(members).single { it.path("id").asString() == guest.id }
        assertTrue(colleague.path("capabilities").path("manage").asBoolean())
        owner.call("POST", invitations, 409, """{"email":"${guest.email}","role":"EDITOR"}""")
        guest.call("GET", invitations, 404)
        guest.call("PUT", "$members/${guest.id}", 404, """{"role":"EDITOR"}""")
        guest.call("DELETE", "$members/${owner.id}", 404)
        owner.call("PUT", "$members/${guest.id}", 204, """{"role":"EDITOR"}""")
        val editor = guest.get("projects").single()
        assertEquals("EDITOR", editor.path("role").asString())
        assertTrue(editor.path("capabilities").path("createTask").asBoolean())
        assertFalse(editor.path("capabilities").path("manageMembers").asBoolean())
        guest.call("DELETE", "$members/${guest.id}", 204)
        assertTrue(guest.get("projects").isEmpty)
        guest.call("GET", members, 404)
        val events = owner.activity().toList().map { it.path("event").asString() }
        assertTrue(events.containsAll(listOf("MEMBER_JOINED", "MEMBER_ROLE_CHANGED", "MEMBER_LEFT")))
    }

    @Test
    fun `declined cancelled and expired invitations cannot be consumed`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        for (actor in listOf(owner, guest)) {
            val invitation = owner.invite(project, guest)
            actor.call("DELETE", "invitations/$invitation", 204)
            guest.call("POST", "invitations/$invitation/accept", 404)
        }
        val expired = owner.invite(project, guest)
        db.update("UPDATE project_invitations SET expires_at=now() WHERE id=?", UUID.fromString(expired))
        assertTrue(guest.get("invitations").isEmpty)
        guest.call("POST", "invitations/$expired/accept", 404)
        val replacement = owner.invite(project, guest)
        assertNotEquals(expired, replacement)
        guest.accept(replacement)
    }

    @Test
    @Transactional
    fun `the final write rejects an invitation that expires after the project lock`(
        @Autowired access: CollaborationRepository,
    ) {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val invitation = UUID.fromString(owner.invite(project, guest))
        val actor = UUID.fromString(guest.id)
        assertNotNull(access.lockForAcceptance(actor, invitation))
        db.update("UPDATE project_invitations SET expires_at=clock_timestamp() WHERE id=?", invitation)
        assertFalse(access.accept(actor, invitation))
        assertTrue(access.members(actor, UUID.fromString(project)).isEmpty())
    }

    @Test
    fun `competing accepts grant one membership and create one event`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val invitation = owner.invite(project, guest)
        val attempts = List(2) {
            CompletableFuture.supplyAsync {
                guest.call("POST", "invitations/$invitation/accept", 204, alternative = 404)
            }
        }
        assertEquals(1, attempts.count { it.join().isNull })
        assertEquals(1, owner.activity().count { it.path("event").asString() == "MEMBER_JOINED" })
        assertEquals(2, owner.get("projects/$project/members").size())
    }

    @Test
    fun `tag rename preserves all task associations and never changes another owner`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val active = task(owner, project, "api")
        val trash = task(owner, null, "api")
        owner.call("DELETE", "tasks/$trash", 204)
        val foreign = task(guest, null, "api")
        val existing = owner.get("tags").single()
        assertEquals("api", existing.path("name").asString())
        assertEquals("#64748B", existing.path("color").asString())
        val tag = existing.path("id").asString()
        owner.post("tags", """{"name":"docs","color":"#0f123A"}""")
        owner.call("POST", "tags", 409, """{"name":"api","color":"#00FABC"}""")
        for (invalid in listOf(" ", "a,b", "a\\u0000", "a".repeat(41))) {
            owner.call("POST", "tags", 400, """{"name":"$invalid","color":"#FFFFFF"}""")
        }
        owner.call("POST", "tags", 400, """{"name":"ok","color":"bad"}""")
        val change = """{"name":" Backend ","color":"#e52401"}"""
        owner.call("PUT", "tags/$tag", 409, """{"name":"docs","color":"#000000"}""")
        guest.accept(owner.invite(project, guest))
        guest.call("PUT", "tags/$tag", 404, change)
        owner.call("PUT", "tags/$tag", 204, change)
        val updated = guest.get("tags").single { it.path("ownerId").asString() == owner.id }
        assertEquals("Backend", updated.path("name").asString())
        assertEquals("#E52401", updated.path("color").asString())
        assertEquals(tag, updated.path("id").asString())
        assertEquals(active, owner.get("tasks/page?tag=Backend").path("items").single().path("id").asString())
        assertEquals(trash, owner.get("tasks/page?trash=true&tag=Backend").path("items").single().path("id").asString())
        assertEquals(foreign, guest.get("tasks/page?tag=api").path("items").single().path("id").asString())
        assertFalse(guest.activity().any { it.path("event").asString().startsWith("TAG_") })
        owner.call("DELETE", "projects/$project/members/${guest.id}", 204)
        assertEquals(guest.id, guest.get("tags").single().path("ownerId").asString())
    }

    @Test
    fun `shared tags are unique and visible only through active accessible tasks`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        guest.accept(owner.invite(project, guest))
        owner.post("tags", """{"name":"Privada","color":"#112233"}""")
        val create = """{"title":"Manual","plan":{"projectId":"$project","tags":["api","docs"]}}"""
        val first = owner.post("tasks", create)
        val second = owner.post("tasks", create)
        owner.post("tasks", """{"title":"Sin etiquetas","plan":{"projectId":"$project"}}""")
        fun labels() = guest.get("tags").toList().map { it.path("name").asString() }
        assertEquals(listOf("api", "docs"), labels())
        owner.call("DELETE", "tasks/$first", 204)
        assertEquals(listOf("api", "docs"), labels())
        owner.call("DELETE", "tasks/$second", 204)
        assertTrue(labels().isEmpty())
        assertEquals(3, owner.get("tags").size())
    }

    @Test
    fun `shared counts include active tasks only and disappear after revocation`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        guest.accept(owner.invite(project, guest))
        task(owner, project)
        val finished = task(owner, project)
        val discarded = task(owner, project)
        owner.call("PATCH", "tasks/$finished/complete", 204)
        owner.call("PATCH", "tasks/$discarded/complete", 204)
        owner.call("DELETE", "tasks/$discarded", 204)
        for (viewer in listOf(owner, guest)) {
            val visible = viewer.get("projects").single()
            assertEquals(2, visible.path("total").asInt())
            assertEquals(1, visible.path("completed").asInt())
        }
        owner.call("DELETE", "projects/$project/members/${guest.id}", 204)
        assertTrue(guest.get("projects").isEmpty)
    }

    @Test
    fun `activity includes actor and subtasks with filtered pagination and follows current permissions`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val id = task(owner, project)
        guest.accept(owner.invite(project, guest, "EDITOR"))
        val item = guest.post("tasks/$id/subtasks", """{"title":"Nota"}""")
        guest.call("PATCH", "tasks/$id/subtasks/$item", 204, """{"done":true}""")
        val page = owner.get("activity?taskId=$id&size=1")
        assertTrue(page.path("hasMore").asBoolean())
        val latest = page.path("items").single()
        assertEquals(guest.id, latest.path("actorId").asString())
        assertEquals("Ana", latest.path("actorName").asString())
        assertEquals("SUBTASK_CHECKED", latest.path("event").asString())
        assertEquals("Nota", latest.path("detail").asString())
        assertNotNull(Instant.parse(latest.path("occurredAt").asString()))
        val previous = guest.activity("?page=1&size=1&taskId=$id").single()
        assertEquals("SUBTASK_ADDED", previous.path("event").asString())
        val cursor = page.path("nextBeforeId").asString()
        assertEquals(latest.path("id").asLong().toString(), cursor)
        guest.post("tasks/$id/subtasks", """{"title":"Posterior"}""")
        val following = "?taskId=$id&projectId=$project&size=1&beforeId=$cursor"
        assertEquals(previous, guest.activity(following).single())
        for (query in listOf(
            "size=0", "size=101", "page=-1", "page=2147483647&size=2",
            "beforeId=0", "beforeId=-1", "beforeId=$cursor&page=1", "beforeId=text",
        )) {
            guest.call("GET", "activity?$query", 400)
        }
        owner.call("DELETE", "projects/$project/members/${guest.id}", 204)
        assertTrue(guest.activity(following).isEmpty)
        assertTrue(guest.activity("?taskId=$id").isEmpty)
        assertTrue(guest.activity("?projectId=$project").isEmpty)
    }

    @Test
    fun `database refuses foreign project association even on direct write`() {
        val owner = Person()
        val other = Person()
        val ownTask = task(owner, null)
        val foreignProject = other.project()
        assertThrows(DataIntegrityViolationException::class.java) {
            db.update("UPDATE tasks SET project_id=? WHERE id=?", UUID.fromString(foreignProject), UUID.fromString(ownTask))
        }
    }

    @Test
    fun `the same session sees membership and role changes on every task operation`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val route = "projects/$project/members/${guest.id}"
        val id = task(owner, project)
        val create = """{"title":"Revisión","plan":{"projectId":"$project"}}"""
        guest.call("GET", "tasks/$id", 404)
        guest.call("POST", "tasks", 404, create)
        guest.accept(owner.invite(project, guest))
        guest.get("tasks/$id/plan")
        assertFalse(guest.get("tasks/page").path("items").single().path("editable").asBoolean())
        guest.call("POST", "tasks", 403, create)
        guest.call("POST", "tasks/$id/subtasks", 403, """{"title":"Nota"}""")
        guest.call("PATCH", "tasks/$id/complete", 403)
        guest.call("DELETE", "tasks/$id", 403)
        owner.call("PUT", route, 204, """{"role":"EDITOR"}""")
        val newTask = guest.post("tasks", create)
        val recordedOwner = db.queryForObject(
            "SELECT owner_id FROM tasks WHERE id=?", UUID::class.java, UUID.fromString(newTask),
        )
        assertEquals(owner.id, recordedOwner.toString())
        guest.call("PUT", "tasks/$id/plan", 403, "{}")
        guest.call("PATCH", "tasks/$id/priority", 204, """{"priority":"HIGH"}""")
        guest.call("DELETE", "tasks/$id", 204)
        owner.call("PUT", route, 204, """{"role":"VIEWER"}""")
        guest.call("POST", "tasks/$id/restore", 403)
        owner.call("POST", "tasks/$id/restore", 204)
        owner.call("DELETE", route, 204)
        guest.call("GET", "tasks/$newTask", 404)
        guest.call("GET", "tasks/$id/plan", 404)
        guest.call("DELETE", "tasks/$id", 404)
        assertTrue(guest.get("tasks/page").path("items").isEmpty)
        assertEquals(2, owner.get("projects").single().path("total").asInt())
    }

    @Test
    fun `project filters and history follow task movement without exposing the private timeline`() {
        val owner = Person()
        val guest = Person()
        val group = owner.project()
        guest.accept(owner.invite(group, guest))
        val task = task(owner, null)
        val day = "2030-10-15"
        val filter = "projectId=$group"
        fun counters() = guest.get("tasks/counters?day=$day&$filter").path("total").asInt()
        fun month() = guest.get("tasks/month?day=$day&$filter")
        assertEquals(0, counters())
        assertTrue(month().isEmpty)
        assertEquals(task, owner.get("tasks/page?unassigned=true").path("items").single().path("id").asString())
        owner.call("GET", "tasks/page?unassigned=true&$filter", 400)
        val plan = """{"projectId":"$group","dueDate":"$day"}"""
        owner.call("PUT", "tasks/$task/plan", 204, plan)
        assertEquals(1, counters())
        assertEquals(1, month().path(day).asInt())
        assertTrue(owner.get("tasks/page?unassigned=true").path("items").isEmpty)
        assertEquals(task, guest.get("tasks/page?$filter").path("items").single().path("id").asString())
        assertEquals("TASK_REASSIGNED", guest.activity("?taskId=$task").single().path("event").asString())
        owner.call("PUT", "tasks/$task/plan", 204, "{}")
        assertTrue(guest.activity("?taskId=$task").isEmpty)
        assertTrue(month().isEmpty)
        assertEquals(0, counters())
        assertEquals(3, owner.activity("?taskId=$task").size())
    }

    @Test
    fun `moving a shared task isolates each project timeline and cancels personal reminders on access loss`() {
        val owner = Person()
        val editor = Person()
        val viewer = Person()
        val source = owner.project()
        val target = owner.post("projects", """{"name":"Publicación"}""")
        editor.accept(owner.invite(source, editor, "EDITOR"))
        viewer.accept(owner.invite(target, viewer))
        val id = task(editor, source)
        val timeline = "?taskId=$id"
        val schedule = """{"localTime":"${LocalDate.now().plusDays(2)}T10:00","timeZone":"UTC"}"""
        val reminders = "tasks/reminders"
        owner.call("PUT", "tasks/$id/reminder", 204, schedule)
        editor.call("PUT", "tasks/$id/reminder", 204, schedule)
        val ownerReminder = owner.get(reminders).single().path("id").asString()
        editor.call("DELETE", "$reminders/$ownerReminder", 404)
        assertEquals("TASK_CREATED", editor.activity(timeline).single().path("event").asString())
        assertTrue(viewer.activity(timeline).isEmpty)
        val ownTask = task(editor, null)
        editor.call("PUT", "tasks/$ownTask/plan", 403, """{"projectId":"$source"}""")
        val reassignment = """{"projectId":"$target"}"""
        editor.call("PUT", "tasks/$id/plan", 403, reassignment)
        owner.call("PUT", "tasks/$id/plan", 204, reassignment)
        assertTrue(editor.activity(timeline).isEmpty)
        assertTrue(editor.get(reminders).isEmpty)
        editor.call("PUT", "tasks/$id/reminder", 404, schedule)
        assertEquals("TASK_REASSIGNED", viewer.activity(timeline).single().path("event").asString())
        assertTrue(viewer.get(reminders).isEmpty)
        viewer.call("PUT", "tasks/$id/reminder", 204, schedule)
        assertEquals(id, viewer.get(reminders).single().path("taskId").asString())
        owner.call("DELETE", "projects/$target/members/${viewer.id}", 204)
        assertTrue(viewer.activity(timeline).isEmpty)
        viewer.accept(owner.invite(target, viewer))
        assertTrue(viewer.get(reminders).isEmpty)
        owner.call("PUT", "tasks/$id/plan", 204, """{"projectId":"$source"}""")
        assertTrue(editor.get(reminders).isEmpty)
        assertEquals(ownerReminder, owner.get(reminders).single().path("id").asString())
        assertEquals(3, owner.activity(timeline).size())
    }

    @Test
    fun `archiving blocks new assignments and pending acceptance until restored`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        val invitation = owner.invite(project, guest)
        val update = """{"name":"Diseño","color":"#0EA5E9","icon":"music","archived":true}"""
        owner.call("PUT", "projects/$project", 204, update)
        assertTrue(guest.get("invitations").isEmpty)
        guest.call("POST", "invitations/$invitation/accept", 409)
        owner.call("POST", "tasks", 409, """{"title":"Nuevo","plan":{"projectId":"$project"}}""")
        owner.call("PUT", "projects/$project", 204, update.replace("true", "false"))
        guest.accept(invitation)
        assertEquals(1, guest.get("projects").size())
    }

    @Test
    fun `future recipients can join and closing a member account preserves the project without its old identity`() {
        val owner = Person()
        val project = owner.project()
        val address = "${UUID.randomUUID()}@example.org"
        val invitation = owner.post("projects/$project/invitations", """{"email":"$address","role":"EDITOR"}""")
        val guest = Person(email = address)
        guest.accept(invitation)
        val task = task(guest, project)
        fun joined() = owner.activity("?projectId=$project").single { it.path("event").asString() == "MEMBER_JOINED" }
        assertEquals("Ana", joined().path("detail").asString())
        guest.closeAccount()
        assertEquals(owner.id, owner.get("projects/$project/members").single().path("id").asString())
        assertEquals(1, owner.get("projects").single().path("total").asInt())
        assertTrue(owner.activity("?taskId=$task").single().path("actorId").isNull)
        val former = joined()
        assertTrue(former.path("actorId").isNull)
        assertEquals("Cuenta no disponible", former.path("actorName").asString())
        assertTrue(former.path("detail").isNull)
        val newAccount = Person(email = address)
        assertTrue(newAccount.get("projects").isEmpty)
        assertTrue(newAccount.get("invitations").isEmpty)
        newAccount.call("GET", "tasks/$task/plan", 404)
    }

    @Test
    fun `closing the owner account removes memberships pending invitations and project activity`() {
        val owner = Person()
        val guest = Person()
        val project = owner.project()
        guest.accept(owner.invite(project, guest, "EDITOR"))
        task(guest, project)
        owner.post("projects/$project/invitations", """{"email":"future@example.org","role":"VIEWER"}""")
        owner.closeAccount()
        assertTrue(guest.get("projects").isEmpty)
        assertTrue(guest.get("tags").isEmpty)
        assertTrue(guest.activity("?projectId=$project").isEmpty)
        assertTrue(guest.get("tasks/page").path("items").isEmpty)
        assertEquals(0, db.queryForObject(
            "SELECT count(*) FROM project_invitations WHERE project_id=?", Int::class.java, UUID.fromString(project),
        ))
    }

    private fun task(person: Person, project: String?, tag: String = "x"): String {
        val plan = json.writeValueAsString(mapOf("projectId" to project, "tags" to listOf(tag)))
        return person.post("tasks", """{"title":"Probar","plan":$plan}""")
    }
}
