package com.danidev.taskflow.transport.tls

import java.nio.file.Files
import java.nio.file.Path
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment

class InternalTls internal constructor(caPath: String, required: Boolean = false) {
    val context: SSLContext? = if (caPath.isEmpty() && !required) null else trust(caPath)

    // Never install this CA in the process-wide trust store used by SMTP or other clients.
    private fun trust(path: String): SSLContext {
        require(path.isNotBlank() && Files.isRegularFile(Path.of(path))) { "TASKFLOW_INTERNAL_CA requires a CA file" }
        val pem = Files.readString(Path.of(path), Charsets.US_ASCII).trim()
        require(pem.startsWith("-----BEGIN CERTIFICATE-----") && pem.endsWith("-----END CERTIFICATE-----"))
        val input = pem.byteInputStream(Charsets.US_ASCII)
        val ca = CertificateFactory.getInstance("X.509").generateCertificate(input) as X509Certificate
        require(input.available() == 0 && ca.basicConstraints >= 0 && ca.keyUsage?.get(5) != false) {
            "TASKFLOW_INTERNAL_CA requires one CA certificate"
        }
        ca.checkValidity()
        val store = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setCertificateEntry("taskflow", ca)
        }
        val managers = TrustManagerFactory.getInstance("PKIX").apply { init(store) }
        return SSLContext.getInstance("TLS").apply { init(emptyArray(), managers.trustManagers, null) }
    }
}

@Configuration(proxyBeanMethods = false)
internal class InternalTlsConfiguration {
    @Bean
    fun internalTls(environment: Environment): InternalTls =
        InternalTls(environment.getProperty("taskflow.internal.ca", ""), environment.matchesProfiles("prod"))
}
