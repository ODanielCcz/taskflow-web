package com.danidev.taskflow.testing

import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.nio.file.Path
import java.util.Base64
import java.util.UUID
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import org.springframework.context.ApplicationContext

// One disposable loopback server per submission. Record only verbs, never the AUTH argument.
class SmtpFixture(
    private val tls: TlsFixture,
    private val rejectCertificate: Boolean = false,
    private val offerTls: Boolean = true,
    private val offerAuth: Boolean = true,
    private val dropAfterData: Boolean = false,
) {
    val commands = mutableListOf<String>()
    val password = UUID.randomUUID().toString()
    var message: String? = null
        private set

    fun submit(
        host: String = "127.0.0.1",
        ca: Path? = tls.ca,
        credential: String? = password,
        send: (ApplicationContext) -> Unit,
    ) {
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 5_000
            smtpApplication(
                "SMTP_HOST=$host", "SMTP_PORT=${server.localPort}", "SMTP_AUTH=${credential != null}", "SMTP_TLS=true",
                "SMTP_USER=${if (credential == null) "" else "sender"}", "SMTP_PASSWORD=${credential.orEmpty()}",
                "TASKFLOW_SMTP_CA=${ca ?: ""}",
                "spring.mail.properties.mail.smtp.localhost=localhost",
            ).run { app ->
                check(app.startupFailure == null) { "SMTP application failed to initialize" }
                val received = FutureTask { server.accept().use { exchange(it, secure = false) } }
                Thread.startVirtualThread(received)
                send(app)
                received.get(6, TimeUnit.SECONDS)
            }
        }
    }

    private fun exchange(socket: Socket, secure: Boolean) {
        socket.soTimeout = 5_000
        val input = socket.getInputStream().bufferedReader()
        val output = socket.getOutputStream().bufferedWriter()
        fun reply(text: String) {
            output.write("$text\r\n")
            output.flush()
        }
        if (!secure) reply("220 loopback")
        var authenticated = false
        while (true) {
            val line = input.readLine() ?: return
            val verb = line.substringBefore(' ')
            commands.add(verb)
            when (verb) {
                "EHLO" -> {
                    reply("250-loopback")
                    if (offerTls && !secure) reply("250-STARTTLS")
                    // Advertise AUTH before STARTTLS too to catch premature credential disclosure.
                    reply(if (!secure || offerAuth) "250 AUTH PLAIN" else "250 SIZE 1048576")
                }
                "STARTTLS" -> {
                    check(offerTls && !secure)
                    reply("220 Ready")
                    upgrade(socket)
                    return
                }
                "AUTH" -> {
                    check(secure && line.startsWith("AUTH PLAIN "))
                    val fields = Base64.getDecoder().decode(line.substringAfterLast(' ')).decodeToString().split('\u0000')
                    authenticated = fields.size == 3 && fields[1] == "sender" && fields[2] == password
                    reply(if (authenticated) "235 Authenticated" else "535 private-rejection")
                }
                "MAIL", "RCPT" -> {
                    check(secure && (authenticated || !offerAuth))
                    reply("250 OK")
                }
                "DATA" -> {
                    check(secure && (authenticated || !offerAuth))
                    reply("354 Go ahead")
                    message = buildString {
                        while (true) {
                            val data = requireNotNull(input.readLine())
                            if (data == ".") break
                            append(data.removePrefix(".")).append("\r\n")
                        }
                    }
                    if (dropAfterData) return
                    reply("250 Accepted")
                }
                "QUIT" -> {
                    reply("221 Closing")
                    return
                }
                else -> error("Unexpected SMTP command")
            }
        }
    }

    private fun upgrade(socket: Socket) {
        val wrapped = tls.server.socketFactory.createSocket(socket, "127.0.0.1", socket.port, true) as SSLSocket
        wrapped.use {
            it.useClientMode = false
            try {
                it.startHandshake()
            } catch (failure: SSLException) {
                if (!rejectCertificate) throw failure
                return
            } catch (failure: SocketException) {
                // A client rejecting the certificate may close TCP before the TLS alert is written.
                if (!rejectCertificate) throw failure
                return
            }
            exchange(it, secure = true)
        }
    }
}
