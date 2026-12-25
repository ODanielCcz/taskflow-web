package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.LiveSignal
import com.danidev.taskflow.task.application.port.output.ChangeFeed
import com.danidev.taskflow.task.application.port.output.ChangeStream
import com.danidev.taskflow.task.application.port.output.UserChange
import org.postgresql.PGConnection
import org.springframework.stereotype.Component
import java.sql.Connection
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.sql.DataSource

@Component
class JdbcChangeFeed(private val dataSource: DataSource) : ChangeFeed {
    override fun open(): ChangeStream {
        val connection = dataSource.connection
        return try {
            check(connection.autoCommit)
            connection.setNetworkTimeout(Runnable::run, 5_000)
            val postgres = connection.unwrap(PGConnection::class.java)
            connection.createStatement().use { it.execute("LISTEN taskflow_live") }
            PostgresStream(connection, postgres)
        } catch (exception: Exception) {
            connection.close()
            throw exception
        }
    }
}

private class PostgresStream(private val connection: Connection, private val postgres: PGConnection) : ChangeStream {
    private var verifiedAt = System.nanoTime()

    override fun receive(): List<UserChange> {
        // A silent network failure looks like an idle LISTEN. Bound the time to detect it.
        if (System.nanoTime() - verifiedAt >= TimeUnit.SECONDS.toNanos(15)) {
            check(connection.isValid(3))
            verifiedAt = System.nanoTime()
        }
        return postgres.getNotifications(1_000).orEmpty().mapNotNull {
            if (it.name == "taskflow_live") decode(it.parameter) else null
        }
    }

    // Do not propagate unknown messages or arbitrary SQL payloads to clients.
    private fun decode(payload: String): UserChange? {
        val signal = when (payload.substringBefore(':')) {
            "tasks" -> LiveSignal.TASKS
            "projects" -> LiveSignal.PROJECTS
            "access" -> LiveSignal.ACCESS
            "sessions" -> LiveSignal.SESSIONS
            else -> return null
        }
        val user = payload.substringAfter(':', "")
        if (user.length != 36) return null
        val id = runCatching { UUID.fromString(user) }.getOrNull() ?: return null
        return UserChange(id, signal)
    }

    override fun close() {
        // LISTEN is session-scoped. Do not return a subscribed connection to the pool.
        connection.use { it.createStatement().use { statement -> statement.execute("UNLISTEN taskflow_live") } }
    }
}
