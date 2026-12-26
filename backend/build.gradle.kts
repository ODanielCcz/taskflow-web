import org.gradle.testing.jacoco.tasks.JacocoCoverageVerification
import org.gradle.testing.jacoco.tasks.JacocoReport
import org.jetbrains.kotlin.gradle.dsl.KotlinJvmProjectExtension

plugins {
    kotlin("kapt") version "2.4.21" apply false
    kotlin("jvm") version "2.4.21" apply false
    kotlin("plugin.spring") version "2.4.21" apply false
    id("org.springframework.boot") version "4.2.1" apply false
    id("io.spring.dependency-management") version "1.1.7" apply false
}

// The two services share transport setup and test fixtures. Neither depends on the other service.
subprojects {
    apply(plugin = "org.jetbrains.kotlin.jvm")
    apply(plugin = "org.jetbrains.kotlin.plugin.spring")
    apply(plugin = "org.springframework.boot")
    apply(plugin = "io.spring.dependency-management")
    apply(plugin = "jacoco")

    group = "com.danidev"
    version = "0.0.1-SNAPSHOT"
    repositories { mavenCentral() }
    extensions.configure<KotlinJvmProjectExtension> {
        jvmToolchain(21)
        compilerOptions { freeCompilerArgs.addAll("-Xjsr305=strict") }
        sourceSets.named("main") { kotlin.srcDir(rootProject.file("transport/kotlin")) }
        sourceSets.named("test") { kotlin.srcDir(rootProject.file("test-support/kotlin")) }
    }
    extensions.configure<SourceSetContainer> {
        named("main") { resources.srcDir(rootProject.file("transport/resources")) }
        named("test") { resources.srcDir(rootProject.file("test-support/resources")) }
    }

    val detektCli = configurations.create("detektCli")
    val ktlintCli = configurations.create("ktlintCli")
    dependencies {
        "implementation"("org.springframework.boot:spring-boot-starter-webmvc")
        "implementation"("org.springframework.boot:spring-boot-starter-jdbc")
        "implementation"("org.springframework.boot:spring-boot-starter-flyway")
        "implementation"("org.springframework.boot:spring-boot-starter-actuator")
        "implementation"("org.springframework.boot:spring-boot-starter-mail")
        "implementation"("org.eclipse.angus:angus-mail")
        "implementation"("org.jetbrains.kotlin:kotlin-reflect")
        "implementation"("tools.jackson.module:jackson-module-kotlin")
        "implementation"("com.rabbitmq:amqp-client")
        "implementation"("io.opentelemetry:opentelemetry-sdk")
        "implementation"("io.opentelemetry:opentelemetry-exporter-otlp")
        "testImplementation"("io.opentelemetry:opentelemetry-sdk-testing")
        "runtimeOnly"("org.flywaydb:flyway-database-postgresql")
        "runtimeOnly"("org.postgresql:postgresql")
        "runtimeOnly"("io.micrometer:micrometer-registry-prometheus")
        "testImplementation"("com.tngtech.archunit:archunit:1.4.1")
        "testImplementation"("org.springframework.boot:spring-boot-starter-test")
        "testImplementation"("org.jetbrains.kotlin:kotlin-test-junit5")
        "testImplementation"("org.testcontainers:testcontainers-postgresql")
        "testRuntimeOnly"("org.junit.platform:junit-platform-launcher")
        detektCli("io.gitlab.arturbosch.detekt:detekt-cli:1.23.8:all") { isTransitive = false }
        ktlintCli("com.pinterest.ktlint:ktlint-cli:1.7.1:all") { isTransitive = false }
    }

    tasks.withType<Test> {
        useJUnitPlatform()
        // Keep the test JWT fixture independent of credentials inherited from the developer shell.
        setEnvironment(environment.filterKeys { !it.equals("TASKFLOW_JWT_SECRET", ignoreCase = true) })
    }
    extensions.configure<JacocoPluginExtension> { toolVersion = "0.8.13" }
    tasks.named<JacocoReport>("jacocoTestReport") {
        dependsOn("test")
        reports {
            xml.required.set(true)
            html.required.set(true)
        }
    }
    tasks.named<JacocoCoverageVerification>("jacocoTestCoverageVerification") {
        dependsOn("test")
        violationRules {
            rule {
                limit {
                    counter = "LINE"
                    minimum = "0.85".toBigDecimal()
                }
            }
        }
    }
    tasks.register<JavaExec>("detekt") {
        classpath = detektCli
        mainClass.set("io.gitlab.arturbosch.detekt.cli.Main")
        args("--input", "src/main/kotlin,../transport/kotlin", "--config", rootProject.file("config/detekt.yml"),
            "--report", "xml:build/reports/detekt.xml")
    }
    tasks.register<JavaExec>("ktlint") {
        classpath = ktlintCli
        mainClass.set("com.pinterest.ktlint.Main")
        workingDir(rootProject.projectDir)
        args("${project.name}/src/**/*.kt", "transport/kotlin/**/*.kt", "test-support/kotlin/**/*.kt")
    }
    tasks.named("check") {
        dependsOn("jacocoTestCoverageVerification", "detekt", "ktlint")
    }
}
