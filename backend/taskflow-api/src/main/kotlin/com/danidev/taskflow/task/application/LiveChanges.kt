package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.ChangeFeed
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

enum class LiveSignal { TASKS, PROJECTS, ACCESS, SESSIONS, DISCONNECTED }

private class Subscriber(val notify: (LiveSignal) -> Unit)

private class Audience {
    val ready = CountDownLatch(1)
    val finished = CountDownLatch(1)
    val viewers = mutableMapOf<UUID, MutableSet<Subscriber>>()
    var size = 0
}

/** One reader for all connected accounts. Observers only enqueue signals. */
class LiveChanges(private val feed: ChangeFeed) : AutoCloseable {
    private var current: Audience? = null
    private var closed = false

    /** Return only when LISTEN is active. A null result asks the browser to retry. */
    fun watch(user: UUID, observer: (LiveSignal) -> Unit): AutoCloseable? {
        val subscriber = Subscriber(observer)
        val audience = register(user, subscriber) ?: return null
        val subscription = AutoCloseable { remove(audience, user, subscriber) }
        var attached = false
        try {
            attached = audience.ready.await(8, TimeUnit.SECONDS) && synchronized(this) { current === audience }
            return if (attached) subscription else null
        } finally {
            if (!attached) subscription.close()
        }
    }

    @Synchronized
    private fun register(user: UUID, subscriber: Subscriber): Audience? {
        if (closed) return null
        val audience = current ?: Audience()
        if (audience.size >= 512 || (audience.viewers[user]?.size ?: 0) >= 16) return null
        audience.viewers.getOrPut(user) { mutableSetOf() }.add(subscriber)
        audience.size++
        if (current == null) {
            current = audience
            Thread.ofPlatform().daemon().name("taskflow-live").start { follow(audience) }
        }
        return audience
    }

    @Synchronized
    private fun remove(audience: Audience, user: UUID, subscriber: Subscriber) {
        val group = audience.viewers[user] ?: return
        if (group.remove(subscriber)) audience.size--
        if (group.isEmpty()) audience.viewers.remove(user)
    }

    private fun follow(audience: Audience) {
        try {
            feed.open().use { stream ->
                try {
                    audience.ready.countDown()
                    while (needed(audience)) {
                        for (change in stream.receive()) {
                            synchronized(this) {
                                audience.viewers[change.recipient]?.forEach { it.notify(change.signal) }
                            }
                        }
                    }
                } finally {
                    // Allow a fresh subscription even when closing the old connection stalls.
                    disconnect(audience)
                }
            }
        } catch (exception: Exception) {
            disconnect(audience)
            System.getLogger(javaClass.name).log(
                System.Logger.Level.WARNING, "Change feed interrupted ({0}). Clients will resynchronize.", exception.javaClass.simpleName,
            )
        } finally {
            audience.finished.countDown()
        }
    }

    @Synchronized
    private fun needed(audience: Audience): Boolean {
        if (current !== audience) return false
        if (audience.size > 0) return true
        current = null
        return false
    }

    @Synchronized
    private fun disconnect(audience: Audience) {
        if (current !== audience) return
        current = null
        audience.ready.countDown()
        audience.viewers.values.forEach { group -> group.forEach { it.notify(LiveSignal.DISCONNECTED) } }
        audience.viewers.clear()
    }

    override fun close() {
        val cleanup = synchronized(this) {
            closed = true
            val audience = current ?: return
            val listening = audience.ready.count == 0L
            disconnect(audience)
            if (!listening) return
            audience.finished
        }
        // Leave time for the bounded receive and UNLISTEN before Spring closes the data source.
        cleanup.await(1500, TimeUnit.MILLISECONDS)
    }
}
