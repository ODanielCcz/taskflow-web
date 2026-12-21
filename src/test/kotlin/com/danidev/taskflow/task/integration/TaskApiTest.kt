package com.danidev.taskflow.task.integration

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.UUID

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = ["server.address=127.0.0.1"])
class TaskApiTest {
    @LocalServerPort private var port = 0
    private val client = HttpClient.newHttpClient()
    private val json = JsonMapper()
    private val base = "/api/tasks"

    private val bearer by lazy { taskBearer(port) }

    private fun request(method: String, path: String, status: Int, body: String? = null, token: String = bearer): String {
        val builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port$path"))
        builder.header("Authorization", "Bearer $token")
        val content = if (body == null) HttpRequest.BodyPublishers.noBody() else {
            builder.header("Content-Type", "application/json")
            HttpRequest.BodyPublishers.ofString(body)
        }
        val response = client.send(builder.method(method, content).build(), HttpResponse.BodyHandlers.ofString())
        assertEquals(status, response.statusCode(), "$method $path ${response.body()}")
        if (status == 201) {
            val id = UUID.fromString(json.readTree(response.body()).path("id").asString())
            assertEquals("$base/$id", response.headers().firstValue("Location").orElseThrow())
        }
        if (status == 204) assertTrue(response.body().isEmpty())
        if (status >= 400) assertEquals(status, json.readTree(response.body()).path("status").asInt())
        return response.body()
    }

    private fun create(): String {
        val body = request("POST", base, 201, """{"title":"Study","description":"Book"}""")
        return "$base/" + json.readTree(body).path("id").asString()
    }

    @Test
    fun `create and retrieve`() {
        val path = create()
        val task = json.readTree(request("GET", path, 200))
        assertEquals("Study", task.path("title").asString())
        assertEquals("PENDING", task.path("status").asString())
        assertEquals(path, "$base/" + task.path("id").asString())
        assertTrue(task.hasNonNull("createdAt"))
    }

    @Test
    fun `rename and clear description`() {
        val path = create()
        request("PATCH", "$path/title", 204, """{"title":"Read"}""")
        request("PATCH", "$path/description", 204, """{"description":null}""")
        val task = json.readTree(request("GET", path, 200))
        assertEquals("Read", task.path("title").asString())
        assertTrue(task.path("description").isNull)
    }

    @Test
    fun `missing description cannot erase data`() {
        val path = create()
        request("PATCH", "$path/description", 400, "{}")
        assertEquals("Book", json.readTree(request("GET", path, 200)).path("description").asString())
    }

    @Test
    fun `completion updates filters and conflicts on repetition`() {
        val path = create()
        val id = path.substringAfterLast('/')
        request("PATCH", "$path/complete", 204)
        request("PATCH", "$path/complete", 409)
        assertTrue(request("GET", "$base?status=COMPLETED", 200).contains(id))
        assertFalse(request("GET", "$base?status=PENDING", 200).contains(id))
    }

    @Test
    fun `deleted task is missing`() {
        val path = create()
        request("DELETE", path, 204)
        request("GET", path, 404)
        request("DELETE", path, 404)
    }

    @Test
    fun `invalid titles are rejected`() {
        request("POST", base, 400, """{"title":" "}""")
        request("POST", base, 400, """{"title":"${"a".repeat(151)}"}""")
        request("POST", base, 400, "{")
    }

    @Test
    fun `bad UUID and status are rejected`() {
        request("GET", "$base/invalid", 400)
        request("GET", "$base?status=INVALID", 400)
    }

    @Test
    fun `OpenAPI describes task endpoints`() {
        val paths = json.readTree(request("GET", "/v3/api-docs", 200)).path("paths")
        assertTrue(paths.path(base).has("post"))
        assertTrue(paths.path("$base/{id}/complete").has("patch"))
    }

    @Test
    fun `other users cannot read change complete or delete a task`() {
        val path = create()
        val other = taskBearer(port)
        val before = request("GET", path, 200)
        request("GET", path, 404, token = other)
        request("PATCH", "$path/title", 404, """{"title":"Foreign"}""", other)
        request("PATCH", "$path/description", 404, """{"description":"Foreign"}""", other)
        request("PATCH", "$path/complete", 404, token = other)
        request("DELETE", path, 404, token = other)
        assertEquals(before, request("GET", path, 200))
    }

    @Test
    fun `ownership is applied before filtering and pagination`() {
        val mine = create().substringAfterLast('/')
        val other = taskBearer(port)
        val foreign = request("POST", base, 201, """{"title":"Other"}""", other)
        val id = json.readTree(foreign).path("id").asString()
        for (query in listOf("", "&status=PENDING")) {
            val page = "$base?size=1&page=0$query"
            assertEquals(mine, json.readTree(request("GET", page, 200)).single().path("id").asString())
            assertEquals(id, json.readTree(request("GET", page, 200, token = other)).single().path("id").asString())
            assertEquals("[]", request("GET", "$base?size=1&page=1$query", 200))
        }
    }
}
