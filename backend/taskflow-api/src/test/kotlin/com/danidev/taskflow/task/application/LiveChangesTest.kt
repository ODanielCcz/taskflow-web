package com.danidev.taskflow.task.application

import com.danidev.taskflow.task.application.port.output.ChangeStream
import com.danidev.taskflow.task.application.port.output.UserChange
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit.SECONDS

class LiveChangesTest {
    private val user = UUID.randomUUID()

    @Test
    fun `an account cannot consume all the slots and closing its subscription releases just one`() {
        val stop = CountDownLatch(1)
        val stream = object : ChangeStream {
            override fun receive(): List<UserChange> {
                stop.await(5, SECONDS)
                return emptyList()
            }

            override fun close() = Unit
        }
        LiveChanges { stream }.use { hub ->
            try {
                val sameObserver: (LiveSignal) -> Unit = {}
                val slots = List(16) { requireNotNull(hub.watch(user, sameObserver)) }
                assertNull(hub.watch(user, sameObserver))
                assertNotNull(hub.watch(UUID.randomUUID(), sameObserver))
                slots.first().close()
                slots.first().close()
                assertNotNull(hub.watch(user, sameObserver))
                assertNull(hub.watch(user, sameObserver))
            } finally {
                stop.countDown()
            }
        }
    }

    @Test
    fun `an unresponsive connection opener cannot hold the registry lock during shutdown`() {
        val opening = CountDownLatch(1)
        val release = CountDownLatch(1)
        val stopped = CountDownLatch(1)
        val hub = LiveChanges {
            opening.countDown()
            release.await(5, SECONDS)
            error("Listener unavailable")
        }
        val subscriber = Thread.startVirtualThread { runCatching { hub.watch(user) {} } }
        try {
            assertTrue(opening.await(2, SECONDS))
            Thread.startVirtualThread {
                hub.close()
                stopped.countDown()
            }
            assertTrue(stopped.await(1, SECONDS))
        } finally {
            release.countDown()
            subscriber.join(2000)
        }
    }

    @Test
    fun `a normal shutdown returns the listener to the pool before destroying the data source`() {
        val receiving = CountDownLatch(1)
        val stopped = CountDownLatch(1)
        val closed = CountDownLatch(1)
        val hub = LiveChanges {
            object : ChangeStream {
                override fun receive(): List<UserChange> {
                    receiving.countDown()
                    stopped.await(3, SECONDS)
                    return emptyList()
                }

                override fun close() {
                    closed.countDown()
                }
            }
        }
        hub.watch(user) { if (it == LiveSignal.DISCONNECTED) stopped.countDown() }
        assertTrue(receiving.await(2, SECONDS))
        hub.close()
        assertEquals(0L, closed.count)
        assertNull(hub.watch(user) {})
    }

    @Test
    fun `lost connections immediately tell subscribers to resync even while database cleanup is blocked`() {
        val fail = CountDownLatch(1)
        val closed = CountDownLatch(1)
        val release = CountDownLatch(1)
        val signalled = CountDownLatch(1)
        val stream = object : ChangeStream {
            override fun receive(): List<UserChange> {
                fail.await(5, SECONDS)
                error("Connection lost")
            }

            override fun close() {
                closed.countDown()
                release.await(5, SECONDS)
            }
        }
        LiveChanges { stream }.use { hub ->
            hub.watch(user) { if (it == LiveSignal.DISCONNECTED) signalled.countDown() }
            try {
                fail.countDown()
                assertTrue(closed.await(2, SECONDS))
                assertTrue(signalled.await(1, SECONDS))
            } finally {
                release.countDown()
            }
        }
    }
}
