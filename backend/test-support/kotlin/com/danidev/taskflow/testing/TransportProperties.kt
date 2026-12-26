package com.danidev.taskflow.testing

import org.springframework.boot.env.YamlPropertySourceLoader
import org.springframework.core.io.ClassPathResource

/** Load each service's actual import for the lightweight transport tests that do not start Spring Boot. */
internal fun transportProperties() = YamlPropertySourceLoader().run {
    val app = load("app", ClassPathResource("application.yaml")).first()
    val location = requireNotNull(app.getProperty("spring.config.import") as? String)
    require(location.startsWith("classpath:"))
    load("transport", ClassPathResource(location.removePrefix("classpath:"))).single()
}
