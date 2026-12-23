package com.danidev.taskflow.infrastructure

import io.swagger.v3.oas.models.OpenAPI
import io.swagger.v3.oas.models.Components
import io.swagger.v3.oas.models.info.Info
import io.swagger.v3.oas.models.security.SecurityRequirement
import io.swagger.v3.oas.models.security.SecurityScheme
import org.springdoc.core.customizers.OpenApiCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class ApiDocumentation {
    @Bean
    fun taskflowApi(): OpenAPI = OpenAPI()
        .info(Info().title("TaskFlow").version("1.0").description(
            "Usa el accessToken de /api/auth/login como Bearer. Fechas ISO yyyy-MM-dd. Páginas desde cero."
        ))
        .components(Components().addSecuritySchemes("bearer", SecurityScheme()
            .type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")))

    @Bean
    fun documentRoutes() = OpenApiCustomizer { api ->
        api.paths.forEach { (path, item) ->
            item.readOperations().forEach { operation ->
                if (!path.startsWith("/api/auth/")) operation.addSecurityItem(SecurityRequirement().addList("bearer"))
                operation.parameters = operation.parameters?.filterNot { it.name == "!X-TaskFlow-Web" }
                if (path == "/api/auth/refresh" || path == "/api/auth/logout") {
                    operation.requestBody?.required = false
                    operation.description = "Sin encabezado web indica refreshToken en JSON. En web se usa la cookie."
                }
                operation.summary = when (path) {
                    "/api/tasks/page" -> "Filtrar tareas del usuario y devolver items y hasMore"
                    "/api/tasks/counters" -> "Totales del usuario para la fecha local indicada"
                    "/api/tasks/month" -> "Cantidad de tareas por día del mes"
                    "/api/auth/login", "/api/auth/refresh", "/api/auth/logout" ->
                        "Sesión JSON o cookie HttpOnly con X-TaskFlow-Web igual a 1"
                    else -> operation.summary
                }
            }
        }
    }
}
