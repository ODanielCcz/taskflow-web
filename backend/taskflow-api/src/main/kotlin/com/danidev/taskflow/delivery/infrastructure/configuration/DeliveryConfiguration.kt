package com.danidev.taskflow.delivery.infrastructure.configuration

import com.danidev.taskflow.delivery.application.ReminderDelivery
import com.danidev.taskflow.delivery.application.port.output.RecipientAddress
import com.danidev.taskflow.task.api.ReminderLookup
import com.danidev.taskflow.task.api.ReminderReceipts
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.annotation.Order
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
    @Order(1)
    fun deliverySecurity(http: HttpSecurity, @Value("\${taskflow.service.key}") secret: String): SecurityFilterChain {
        val key = ServiceKey(secret)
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
