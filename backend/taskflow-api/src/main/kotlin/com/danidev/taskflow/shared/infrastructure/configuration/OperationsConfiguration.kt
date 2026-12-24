package com.danidev.taskflow.shared.infrastructure.configuration

import com.danidev.taskflow.shared.application.AccessAttempts
import com.danidev.taskflow.shared.application.PurgeExpiredRecords
import com.danidev.taskflow.shared.application.port.output.AttemptStore
import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.scheduling.annotation.EnableAsync
import org.springframework.scheduling.annotation.EnableScheduling

@Configuration(proxyBeanMethods = false)
@EnableAsync
@EnableScheduling
class OperationsConfiguration {
    @Bean
    fun accessAttempts(store: AttemptStore, @Value("\${taskflow.auth.limit:30}") limit: Int) =
        AccessAttempts(store, limit)

    @Bean
    fun purgeExpiredRecords(stores: List<ExpiredRecords>) = PurgeExpiredRecords(stores)
}
