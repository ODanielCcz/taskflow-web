package com.danidev.taskflow.transport.amqp

import com.danidev.taskflow.testing.TlsFixture
import com.danidev.taskflow.transport.tls.InternalTls
import com.danidev.taskflow.transport.tls.InternalTlsConfiguration
import com.rabbitmq.client.Channel
import com.rabbitmq.client.ConnectionFactory
import java.io.IOException
import java.lang.reflect.Proxy
import java.net.InetAddress
import java.net.Socket
import java.nio.file.Path
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.boot.env.YamlPropertySourceLoader
import org.springframework.core.io.ClassPathResource
import org.springframework.mock.env.MockEnvironment

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RabbitTransportTest {
    private lateinit var fixture: TlsFixture
    private lateinit var tls: InternalTls

    @BeforeAll
    fun certificates(@TempDir dir: Path) {
        fixture = TlsFixture(dir)
        tls = InternalTls(fixture.ca.toString())
    }

    @Test
    fun `the service YAML binds the production CA and credentials without development defaults`() {
        val env = MockEnvironment().withProperty("TASKFLOW_RABBIT_PASSWORD", "secret")
        env.propertySources.addLast(YamlPropertySourceLoader().load("app", ClassPathResource("application.yaml")).first())
        fun configured() = rabbitConnectionFactory(
            env.getRequiredProperty("taskflow.rabbit.host"),
            env.getRequiredProperty("taskflow.rabbit.port", Int::class.java),
            env.getRequiredProperty("taskflow.rabbit.username"),
            env.getRequiredProperty("taskflow.rabbit.password"),
            InternalTlsConfiguration().internalTls(env),
        )
        assertEquals(5672, configured().port)
        env.setActiveProfiles("prod")
        env.setProperty("TASKFLOW_INTERNAL_CA", fixture.ca.toString())
        assertThrows<IllegalArgumentException> { configured() }
        env.setProperty("TASKFLOW_RABBIT_USER", "notifications")
        assertEquals("notifications", configured().username)
        assertEquals(5671, configured().port)
        env.setProperty("TASKFLOW_RABBIT_PORT", "5672")
        assertThrows<IllegalArgumentException> { configured() }
    }

    @Test
    fun `local development keeps AMQP and declares the original topology`() {
        val local = rabbitConnectionFactory("127.0.0.1", -1, "", "secret", InternalTls(""))
        assertFalse(local.isSSL)
        assertEquals(5672, local.port)
        assertEquals("taskflow", local.username)
        assertEquals(listOf("exchangeDeclare", "queueDeclare", "queueDeclare", "queueBind"), declarations(local))
    }

    @Test
    fun `the managed broker requires explicit credentials and never receives topology changes`() {
        val factory = rabbitConnectionFactory("broker", -1, "publisher", "secret", tls)
        assertTrue(factory.isSSL)
        assertEquals(5671, factory.port)
        assertEquals("publisher", factory.username)
        assertEquals(emptyList<String>(), declarations(factory))
        assertThrows<IllegalArgumentException> { rabbitConnectionFactory("broker", 5672, "publisher", "secret", tls) }
        assertThrows<IllegalArgumentException> { rabbitConnectionFactory("broker", 5671, "", "secret", tls) }
        assertThrows<IllegalArgumentException> { rabbitConnectionFactory("broker", 5671, "consumer", " ", tls) }
    }

    @Test
    fun `AMQPS requires both the configured CA and the broker hostname`() {
        val trusted = rabbitConnectionFactory("broker", 5671, "consumer", "secret", tls)
        handshake(trusted, "broker")
        assertThrows<SSLHandshakeException> { handshake(trusted, "other.invalid") }
        val foreign = InternalTls(fixture.otherCa.toString())
        val untrusted = rabbitConnectionFactory("broker", 5671, "consumer", "secret", foreign)
        assertThrows<SSLHandshakeException> { handshake(untrusted, "broker") }
    }

    private fun declarations(factory: ConnectionFactory): List<String> {
        val methods = mutableListOf<String>()
        val channel = Proxy.newProxyInstance(javaClass.classLoader, arrayOf(Channel::class.java)) { _, method, _ ->
            methods.add(method.name)
            null
        } as Channel
        factory.declareLocalTopology(channel)
        return methods
    }

    private fun handshake(factory: ConnectionFactory, hostname: String) {
        val loopback = InetAddress.getByName("127.0.0.1")
        fixture.server.serverSocketFactory.createServerSocket(0, 1, loopback).use { server ->
            server.soTimeout = 3_000
            val peer = FutureTask {
                try {
                    (server.accept() as SSLSocket).use {
                        it.soTimeout = 3_000
                        it.startHandshake()
                    }
                } catch (_: IOException) {
                    // Either peer may abort after a failed certificate or hostname check.
                }
            }
            Thread.startVirtualThread(peer)
            Socket(loopback, server.localPort).use { tcp ->
                val sockets = factory.socketFactory as SSLSocketFactory
                (sockets.createSocket(tcp, hostname, server.localPort, true) as SSLSocket).use {
                    factory.socketConfigurator.configure(it)
                    it.soTimeout = 3_000
                    it.startHandshake()
                }
            }
            peer.get(4, TimeUnit.SECONDS)
        }
    }
}
