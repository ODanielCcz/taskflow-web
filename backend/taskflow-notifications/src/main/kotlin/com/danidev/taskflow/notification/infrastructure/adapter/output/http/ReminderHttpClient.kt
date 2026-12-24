package com.danidev.taskflow.notification.infrastructure.adapter.output.http

import com.danidev.taskflow.notification.application.ReceiptOutcome
import com.danidev.taskflow.notification.application.port.output.*
import com.danidev.taskflow.notification.domain.Reservation
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.transport.tls.InternalTls
import io.opentelemetry.api.trace.SpanKind
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import tools.jackson.core.JacksonException
import tools.jackson.core.StreamReadFeature
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.json.JsonMapper
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.UUID
import javax.net.ssl.SSLParameters

@Component
class ReminderHttpClient(
    @Value("\${taskflow.api.url}") url: String,
    @Value("\${taskflow.service.key}") private val key: String,
    private val telemetry: Telemetry = Telemetry.disabled,
    tls: InternalTls,
) : CurrentReminder, ReceiptSender, AutoCloseable {
    private val base = URI.create(url).apply {
        if (tls.context != null) {
            require(url == "https://api:8080" || url == "https://api:8080/") {
                "TASKFLOW_API_URL must be https://api:8080 for internal TLS"
            }
        } else {
            require(scheme == "http" && host in setOf("127.0.0.1", "localhost", "[::1]"))
            require(userInfo == null && rawPath in setOf("", "/") && query == null && fragment == null)
        }
        require(key.length >= 32 && key.all { it.code in 33..126 })
    }
    private val json = JsonMapper.builder()
        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
        .build()
    private val client = privateHttpClient(tls)

    override fun authorize(reservation: Reservation): Authorization =
        telemetry.span("taskflow.reminders.authorize", SpanKind.CLIENT) {
            val decision = requestAuthorization(reservation)
            Telemetry.result(when (decision) {
                is Authorization.Ready -> "ready"
                Authorization.Defer -> "defer"
                Authorization.Stop -> "stop"
                Authorization.Unavailable -> "unavailable"
            })
            decision
        }

    private fun requestAuthorization(reservation: Reservation): Authorization {
        val response = exchange("POST", reservation.id, "authorize", mapOf(
            "deliveryId" to reservation.deliveryId.toString(), "taskId" to reservation.taskId.toString(),
            "dueAt" to reservation.dueAt.toString(),
        ))
        if (response?.statusCode() != 200) return Authorization.Unavailable
        return try {
            val payload = json.readTree(response.body())
            when (payload.path("decision").asString("")) {
                "READY" -> {
                    val address = payload.path("address")
                    val title = payload.path("title")
                    if (address.isString && title.isString && address.asString().isNotBlank() && title.asString().isNotBlank()) {
                        Authorization.Ready(address.asString(), title.asString())
                    } else {
                        Authorization.Unavailable
                    }
                }
                "DEFER" -> Authorization.Defer
                "STOP" -> Authorization.Stop
                else -> Authorization.Unavailable
            }
        } catch (_: JacksonException) {
            // A body or parser exception may contain private data.
            Authorization.Unavailable
        }
    }

    override fun send(receipt: Receipt): ReceiptOutcome =
        telemetry.span("taskflow.reminders.receipt", SpanKind.CLIENT, receipt.traceParent) {
            sendReceipt(receipt).also { Telemetry.result(it.name.lowercase()) }
        }

    private fun sendReceipt(receipt: Receipt): ReceiptOutcome {
        val response = exchange("PUT", receipt.reminderId, "receipt", mapOf(
            "deliveryId" to receipt.deliveryId.toString(), "result" to receipt.result.name,
        ))
        return when (response?.statusCode()) {
            204 -> ReceiptOutcome.ACCEPTED
            // A rolling upgrade or key rotation can temporarily block this private route.
            401, 403, 404, 408, 429 -> ReceiptOutcome.RETRY
            in 400..499 -> ReceiptOutcome.REJECTED
            else -> ReceiptOutcome.RETRY
        }
    }

    private fun exchange(method: String, id: UUID, action: String, body: Map<String, String>): HttpResponse<ByteArray>? {
        val request = HttpRequest.newBuilder(base.resolve("/internal/v1/reminders/$id/$action"))
            .timeout(Duration.ofSeconds(5))
            .header("X-TaskFlow-Service-Key", key)
            .header("Content-Type", "application/json")
            .apply { Telemetry.currentParent()?.let { header("traceparent", it) } }
            .method(method, HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)))
            .build()
        return try {
            client.send(request, HttpResponse.BodyHandlers.ofByteArray())
        } catch (_: IOException) {
            null
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            null
        }
    }

    override fun close() = client.close()
}

internal fun privateHttpClient(tls: InternalTls): HttpClient = HttpClient.newBuilder()
    .connectTimeout(Duration.ofSeconds(2))
    .proxy(HttpClient.Builder.NO_PROXY)
    .followRedirects(HttpClient.Redirect.NEVER)
    .apply {
        tls.context?.let { context ->
            sslContext(context)
            sslParameters(SSLParameters().apply { endpointIdentificationAlgorithm = "HTTPS" })
        }
    }
    .version(HttpClient.Version.HTTP_1_1)
    .build()
