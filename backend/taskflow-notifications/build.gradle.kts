plugins {
    kotlin("jvm")
    id("org.springframework.boot")
}

dependencies {
    implementation("org.eclipse.angus:angus-mail")
}

tasks.bootJar { archiveFileName.set("taskflow-notifications.jar") }
