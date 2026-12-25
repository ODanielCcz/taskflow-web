package com.danidev.taskflow.task.infrastructure.configuration

import com.danidev.taskflow.task.application.LiveChanges
import com.danidev.taskflow.task.application.port.output.ChangeFeed
import com.danidev.taskflow.task.infrastructure.adapter.input.live.LiveHandshake
import com.danidev.taskflow.task.infrastructure.adapter.input.live.LiveSocket
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.web.socket.config.annotation.EnableWebSocket
import org.springframework.web.socket.config.annotation.WebSocketConfigurer
import java.time.Clock

@Configuration(proxyBeanMethods = false)
@EnableWebSocket
class LiveConfiguration {
    @Bean
    fun liveChanges(feed: ChangeFeed) = LiveChanges(feed)

    @Bean
    fun liveSockets(changes: LiveChanges, decoder: JwtDecoder, clock: Clock) = WebSocketConfigurer { registry ->
        registry.addHandler(LiveSocket(changes, decoder, clock), "/api/live").addInterceptors(LiveHandshake())
    }
}
