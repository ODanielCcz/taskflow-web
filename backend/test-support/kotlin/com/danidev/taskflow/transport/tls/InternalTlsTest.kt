package com.danidev.taskflow.transport.tls

import com.danidev.taskflow.testing.TlsFixture
import java.nio.file.Files
import java.nio.file.Path
import javax.net.ssl.SSLContext
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import org.springframework.mock.env.MockEnvironment

class InternalTlsTest {
    private val config = InternalTlsConfiguration()

    @Test
    fun `an absent CA is only valid outside production`() {
        val local = MockEnvironment()
        assertNull(config.internalTls(local).context)
        val production = MockEnvironment().apply { setActiveProfiles("prod") }
        assertThrows<IllegalArgumentException> { config.internalTls(production) }
        production.setProperty("taskflow.internal.ca", "")
        assertThrows<IllegalArgumentException> { config.internalTls(production) }
    }

    @Test
    fun `supplying a bad path or invalid PEM cannot select plaintext`(@TempDir dir: Path) {
        val invalid = Files.writeString(dir.resolve("invalid.pem"), "invalid")
        for (path in listOf(" ", dir.toString(), dir.resolve("missing.pem").toString(), invalid.toString())) {
            assertThrows<IllegalArgumentException> { InternalTls(path) }
        }
    }

    @Test
    fun `a single CA creates an isolated trust context and a leaf is never a trust anchor`(@TempDir dir: Path) {
        val fixture = TlsFixture(dir)
        val initial = SSLContext.getDefault()
        val env = MockEnvironment().withProperty("taskflow.internal.ca", fixture.ca.toString())
        env.setActiveProfiles("prod")
        val context = requireNotNull(config.internalTls(env).context)
        assertNotSame(initial, context)
        assertSame(initial, SSLContext.getDefault())
        assertThrows<IllegalArgumentException> { InternalTls(fixture.leaf.toString()) }
        Files.writeString(fixture.ca, Files.readString(fixture.ca) + Files.readString(fixture.otherCa))
        assertThrows<IllegalArgumentException> { InternalTls(fixture.ca.toString()) }
    }
}
