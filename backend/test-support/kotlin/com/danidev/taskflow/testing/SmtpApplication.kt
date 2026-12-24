package com.danidev.taskflow.testing

import com.danidev.taskflow.transport.mail.SmtpConfiguration
import org.springframework.boot.autoconfigure.AutoConfigurations
import org.springframework.boot.autoconfigure.ssl.SslAutoConfiguration
import org.springframework.boot.env.YamlPropertySourceLoader
import org.springframework.boot.mail.autoconfigure.MailSenderAutoConfiguration
import org.springframework.boot.test.context.runner.ApplicationContextRunner
import org.springframework.core.env.StandardEnvironment
import org.springframework.core.io.ClassPathResource

// Exercise the real service YAML and Spring Boot mail/SSL auto-configuration, without a database.
fun smtpApplication(vararg settings: String): ApplicationContextRunner =
    ApplicationContextRunner()
        .withInitializer { context ->
            context.environment.propertySources.remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME)
            val yaml = YamlPropertySourceLoader().load("app", ClassPathResource("application.yaml")).first()
            context.environment.propertySources.addLast(yaml)
        }
        .withConfiguration(AutoConfigurations.of(SslAutoConfiguration::class.java, MailSenderAutoConfiguration::class.java))
        .withUserConfiguration(SmtpConfiguration::class.java)
        .withPropertyValues(*settings)
