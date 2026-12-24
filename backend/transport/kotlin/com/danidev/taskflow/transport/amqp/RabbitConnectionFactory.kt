package com.danidev.taskflow.transport.amqp

import com.rabbitmq.client.ConnectionFactory

// Each adapter owns its channel lifecycle, including reconnection and shutdown.
internal fun rabbitConnectionFactory(host: String, port: Int, username: String, password: String) =
    ConnectionFactory().apply {
        setHost(host)
        setPort(port)
        setUsername(username)
        setPassword(password)
        setAutomaticRecoveryEnabled(false)
        setConnectionTimeout(2_000)
        setHandshakeTimeout(3_000)
        setChannelRpcTimeout(3_000)
        setRequestedHeartbeat(15)
        setShutdownTimeout(2_000)
    }
