plugins {
    kotlin("jvm")
    id("org.springframework.boot")
}

tasks.bootJar { archiveFileName.set("taskflow-notifications.jar") }
