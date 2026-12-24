package com.danidev.taskflow.testing

import java.nio.file.Files
import java.nio.file.Path
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.util.UUID
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext

// All keys are ephemeral and stay in the JUnit temporary directory.
class TlsFixture(directory: Path) {
    val ca: Path = directory.resolve("authority.pem")
    val otherCa: Path = directory.resolve("other.pem")
    val leaf: Path = directory.resolve("server.pem")
    val server: SSLContext
    private val password = UUID.randomUUID().toString()
    private val store = directory.resolve("keys.p12")

    init {
        authority("issuer", ca)
        authority("unrelated", otherCa)
        val csr = directory.resolve("server.csr").toString()
        keytool("-genkeypair", "-alias", "server", "-dname", "CN=server", "-keyalg", "EC")
        keytool("-certreq", "-alias", "server", "-file", csr)
        keytool(
            "-gencert", "-alias", "issuer", "-infile", csr, "-outfile", leaf.toString(), "-rfc",
            "-ext", "SAN=ip:127.0.0.1,dns:api,dns:broker", "-ext", "EKU=serverAuth", "-ext", "BC=ca:false",
        )
        val pass = password.toCharArray()
        val all = KeyStore.getInstance("PKCS12").apply { Files.newInputStream(store).use { load(it, pass) } }
        val certificate = Files.newInputStream(leaf).use { CertificateFactory.getInstance("X.509").generateCertificate(it) }
        val keys = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setKeyEntry("server", all.getKey("server", pass), pass, arrayOf(certificate, all.getCertificate("issuer")))
        }
        val managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(keys, pass) }
        server = SSLContext.getInstance("TLS").apply { init(managers.keyManagers, null, null) }
    }

    private fun authority(name: String, path: Path) {
        keytool(
            "-genkeypair", "-alias", name, "-dname", "CN=$name", "-keyalg", "EC",
            "-ext", "BC:critical=ca:true", "-ext", "KU:critical=keyCertSign",
        )
        keytool("-exportcert", "-alias", name, "-file", path.toString(), "-rfc")
    }

    private fun keytool(vararg arguments: String) {
        val tool = if (System.getProperty("os.name").startsWith("Windows")) "keytool.exe" else "keytool"
        val binary = Path.of(System.getProperty("java.home"), "bin", tool)
        val process = ProcessBuilder(
            binary.toString(), *arguments, "-keystore", store.toString(), "-storetype", "PKCS12",
            "-storepass:env", "TASKFLOW_TEST_STORE_PASS",
        ).redirectErrorStream(true).apply {
            environment()["TASKFLOW_TEST_STORE_PASS"] = password
        }.start()
        val output = process.inputStream.bufferedReader().use { it.readText() }
        check(process.waitFor() == 0) { output }
    }
}
