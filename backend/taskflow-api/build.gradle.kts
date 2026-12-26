plugins {
    kotlin("jvm")
    kotlin("kapt")
    id("org.springframework.boot")
}

dependencies {
    val mapstruct = "1.6.3"
    implementation("org.mapstruct:mapstruct:$mapstruct")
    kapt("org.mapstruct:mapstruct-processor:$mapstruct")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:3.3.0")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework:spring-websocket")
    implementation("org.postgresql:postgresql")
    implementation("org.springframework.security:spring-security-oauth2-jose")
    implementation("org.springframework.security:spring-security-oauth2-resource-server")
    implementation("org.bouncycastle:bcprov-jdk18on:1.87")
}

tasks.bootJar { archiveFileName.set("taskflow.jar") }
