package com.danidev.taskflow.task.integration

import java.net.URI
import java.net.http.*
import java.util.UUID
import tools.jackson.databind.json.JsonMapper
import org.junit.jupiter.api.Assertions.assertEquals

internal fun taskBearer(
    port: Int,
    email: String = "${UUID.randomUUID()}@example.org",
    password: String = UUID.randomUUID().toString(),
): String {
    val client = HttpClient.newHttpClient()
    val json = JsonMapper()
    fun post(route: String, expected: Int): String {
        val data = mutableMapOf("email" to email, "password" to password)
        if (route == "register") data["name"] = "Ana"
        val req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:$port/api/auth/$route"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(data))).build()
        val res = client.send(req, HttpResponse.BodyHandlers.ofString())
        assertEquals(expected, res.statusCode())
        return res.body()
    }
    post("register", 201)
    return json.readTree(post("login", 200)).path("accessToken").asString()
}
