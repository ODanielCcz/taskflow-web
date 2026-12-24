plugins {
    jacoco
    kotlin("jvm") version "2.4.21"
    kotlin("plugin.spring") version "2.4.21"

    id("org.springframework.boot") version "4.2.1"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "com.danidev"
version = "0.0.1-SNAPSHOT"
description = "taskflow"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

dependencies {

    // Spring Boot
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-validation")

    // Persistencia
    implementation("org.springframework.boot:spring-boot-starter-jdbc")

    // Migraciones
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    runtimeOnly("org.flywaydb:flyway-database-postgresql")

    // PostgreSQL
    runtimeOnly("org.postgresql:postgresql")

    // Kotlin
    implementation("org.jetbrains.kotlin:kotlin-reflect")

    // JSON
    implementation("tools.jackson.module:jackson-module-kotlin")

    // OpenAPI y Swagger
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.3.0")

    // Seguridad de contraseñas
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.security:spring-security-oauth2-jose")
    implementation("org.springframework.security:spring-security-oauth2-resource-server")
    implementation("org.bouncycastle:bcprov-jdk18on:1.87")

    // Testing
    testImplementation("com.tngtech.archunit:archunit:1.4.1")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")

    // Testcontainers
    testImplementation("org.testcontainers:testcontainers-postgresql")

    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

kotlin {
    compilerOptions {
        freeCompilerArgs.addAll("-Xjsr305=strict")
    }
}

tasks.withType<Test> {
    useJUnitPlatform()
}
val detektCli = configurations.create("detektCli")
val ktlintCli = configurations.create("ktlintCli")

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-mail")
    implementation("org.eclipse.angus:angus-mail")
    runtimeOnly("io.micrometer:micrometer-registry-prometheus")
    detektCli("io.gitlab.arturbosch.detekt:detekt-cli:1.23.8:all") { isTransitive = false }
    ktlintCli("com.pinterest.ktlint:ktlint-cli:1.7.1:all") { isTransitive = false }
}

jacoco { toolVersion = "0.8.13" }

tasks.jacocoTestReport {
    dependsOn(tasks.test)
    reports { xml.required.set(true); html.required.set(true) }
}

tasks.register<JavaExec>("detekt") {
    classpath = detektCli
    mainClass.set("io.gitlab.arturbosch.detekt.cli.Main")
    args("--input", "src/main/kotlin", "--config", "config/detekt.yml",
        "--report", "xml:build/reports/detekt.xml")
}

tasks.register<JavaExec>("ktlint") {
    classpath = ktlintCli
    mainClass.set("com.pinterest.ktlint.Main")
    args("src/**/*.kt")
}

tasks.bootJar { archiveFileName.set("taskflow.jar") }

tasks.jacocoTestCoverageVerification {
    dependsOn(tasks.test)
    violationRules {
        rule {
            limit {
                counter = "LINE"
                minimum = "0.85".toBigDecimal()
            }
        }
    }
}

tasks.check {
    dependsOn(tasks.jacocoTestCoverageVerification, "detekt", "ktlint")
}
