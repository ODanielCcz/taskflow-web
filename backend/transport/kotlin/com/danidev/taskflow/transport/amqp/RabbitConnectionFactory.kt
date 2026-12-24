package com.danidev.taskflow.transport.amqp

import com.danidev.taskflow.transport.tls.InternalTls
import com.rabbitmq.client.Channel
import com.rabbitmq.client.ConnectionFactory

// Each adapter owns its channel lifecycle, including reconnection and shutdown.
internal fun rabbitConnectionFactory(host: String, port: Int, username: String, password: String, tls: InternalTls) =
    ConnectionFactory().apply {
        tls.context?.let { context ->
            require(username.isNotBlank() && password.isNotBlank()) { "AMQPS requires explicit RabbitMQ credentials" }
            require(port == ConnectionFactory.USE_DEFAULT_PORT || port == ConnectionFactory.DEFAULT_AMQP_OVER_SSL_PORT) {
                "AMQPS requires port 5671"
            }
            useSslProtocol(context)
            enableHostnameVerification()
        }
        setHost(host)
        setPort(port)
        setUsername(username.ifEmpty { "taskflow" })
        setPassword(password)
        setAutomaticRecoveryEnabled(false)
        setConnectionTimeout(2_000)
        setHandshakeTimeout(3_000)
        setChannelRpcTimeout(3_000)
        setRequestedHeartbeat(15)
        setShutdownTimeout(2_000)
    }

internal fun ConnectionFactory.declareLocalTopology(channel: Channel) {
    // With AMQPS the broker provisions the topology and each service has only its own permission.
    if (!isSSL) TaskTopology.declare(channel)
}
