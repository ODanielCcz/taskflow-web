package com.danidev.taskflow.delivery.infrastructure.configuration

import com.danidev.taskflow.infrastructure.HttpTelemetryFilter
import com.danidev.taskflow.transport.telemetry.Telemetry
import com.danidev.taskflow.delivery.application.ReminderDelivery
import com.danidev.taskflow.delivery.application.port.output.RecipientAddress
import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.ReminderReceipts
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.annotation.Order
import org.springframework.core.env.Environment
import org.springframework.security.authorization.AuthorizationDecision
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.http.SessionCreationPolicy
import org.springframework.security.web.SecurityFilterChain

@Configuration(proxyBeanMethods = false)
class DeliveryConfiguration {
    @Bean
    fun reminderDelivery(reminders: ReminderLookup, receipts: ReminderReceipts, recipients: RecipientAddress) =
        ReminderDelivery(reminders, receipts, recipients)

    @Bean
    internal fun serviceKey(environment: Environment) = ServiceKey(
        environment.getRequiredProperty("taskflow.service.key"),
        environment.getProperty("TASKFLOW_PREVIOUS_SERVICE_KEY"),
    )

    @Bean
    internal fun httpTelemetryFilter(telemetry: Telemetry, key: ServiceKey) =
        HttpTelemetryFilter(telemetry, key::authorizes)

    @Bean
    @Order(1)
    internal fun deliverySecurity(http: HttpSecurity, key: ServiceKey): SecurityFilterChain {
        return http.securityMatcher("/internal/**")
            .sessionManagement { it.sessionCreationPolicy(SessionCreationPolicy.STATELESS) }
            .requestCache { it.disable() }
            .csrf { it.disable() }
            .exceptionHandling {
                it.authenticationEntryPoint { _, response, _ -> response.status = 401 }
                it.accessDeniedHandler { _, response, _ -> response.status = 401 }
            }
            .authorizeHttpRequests {
                it.anyRequest().access { _, context -> AuthorizationDecision(key.authorizes(context.request)) }
            }
            .build()
    }
}
