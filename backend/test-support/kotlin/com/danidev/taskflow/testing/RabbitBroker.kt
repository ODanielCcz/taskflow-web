package com.danidev.taskflow.testing

import com.rabbitmq.client.Connection
import com.rabbitmq.client.ConnectionFactory
import com.rabbitmq.client.ShutdownSignalException
import org.awaitility.Awaitility.await
import org.testcontainers.containers.GenericContainer
import org.testcontainers.utility.DockerImageName
import java.io.IOException
import java.time.Duration
import java.util.UUID
import java.util.concurrent.TimeoutException

class RabbitBroker : GenericContainer<RabbitBroker>(DockerImageName.parse("rabbitmq:4.2-management-alpine")) {
    val username = "tester"
    val password = UUID.randomUUID().toString()
    val port get() = getMappedPort(5672)

    init {
        withEnv("RABBITMQ_DEFAULT_USER", username)
        withEnv("RABBITMQ_DEFAULT_PASS", password)
        withEnv("RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS", "+S 2:2")
        withExposedPorts(5672)
        withStartupAttempts(3)
    }

    // A mapped TCP port can accept and close a socket before the broker speaks AMQP.
    override fun waitUntilContainerStarted() {
        super.waitUntilContainerStarted()
        await().alias("RabbitMQ AMQP handshake and channel RPC")
            .pollInterval(Duration.ofMillis(250))
            .atMost(Duration.ofSeconds(45))
            .ignoreExceptionsMatching { it is IOException || it is TimeoutException || it is ShutdownSignalException }
            .until {
                client().use { connection ->
                    connection.createChannel().use { channel ->
                        channel.exchangeDeclarePassive("amq.direct")
                        channel.isOpen
                    }
                }
            }
    }

    fun client(): Connection = ConnectionFactory().apply {
        setHost(this@RabbitBroker.host)
        setPort(this@RabbitBroker.port)
        setUsername(this@RabbitBroker.username)
        setPassword(this@RabbitBroker.password)
        setConnectionTimeout(2_000)
        setHandshakeTimeout(3_000)
        setChannelRpcTimeout(3_000)
        setAutomaticRecoveryEnabled(false)
    }.newConnection("taskflow-test")
}
