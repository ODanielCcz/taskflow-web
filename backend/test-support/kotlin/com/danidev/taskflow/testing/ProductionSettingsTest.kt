package com.danidev.taskflow.testing

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer
import org.springframework.boot.test.context.runner.ApplicationContextRunner

class ProductionSettingsTest {
    @Test
    fun `production exposes readiness without including internal details in errors or health`() {
        ApplicationContextRunner()
            // Load the packaged YAML, without the test-only application.properties.
            .withPropertyValues("spring.profiles.active=prod", "spring.config.location=classpath:/application.yaml")
            .withInitializer(ConfigDataApplicationContextInitializer())
            .run { context ->
                val settings = context.environment
                assertEquals("9091", settings.getProperty("management.server.port"))
                assertEquals("health,prometheus", settings.getProperty("management.endpoints.web.exposure.include"))
                assertEquals("readinessState,db", settings.getProperty("management.endpoint.health.group.readiness.include"))
                for (key in listOf("show-details", "show-components")) {
                    assertEquals("never", settings.getProperty("management.endpoint.health.$key"), key)
                }
                for (key in listOf("message", "stacktrace", "binding-errors", "path")) {
                    assertEquals("never", settings.getProperty("spring.web.error.include-$key"), key)
                }
                assertEquals("false", settings.getProperty("spring.web.error.include-exception"))
                assertEquals("false", settings.getProperty("spring.servlet.multipart.enabled"))
            }
    }
}
