package com.danidev.taskflow.auth.infrastructure.configuration

import com.danidev.taskflow.auth.application.LoginResult
import com.danidev.taskflow.auth.application.port.output.TokenGenerator
import com.danidev.taskflow.user.api.ActiveUserLookup
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.oauth2.jose.jws.MacAlgorithm
import org.springframework.security.oauth2.jwt.*
import java.time.Clock
import java.util.*
import javax.crypto.spec.SecretKeySpec

@Configuration(proxyBeanMethods = false)
class JwtConfiguration(
    @Value("\${taskflow.jwt.secret}") secret: String
) {

    private val key = SecretKeySpec(
        Base64.getDecoder()
            .decode(secret)
            .also {
                require(it.size == 32)
            },
        "HmacSHA256"
    )

    private val issuer = "taskflow"

    private val ttl = 900L

    @Bean
    fun tokenGenerator(
        clock: Clock,
        users: ActiveUserLookup
    ): TokenGenerator {

        val encoder = NimbusJwtEncoder
            .withSecretKey(key)
            .algorithm(MacAlgorithm.HS256)
            .build()

        return TokenGenerator { id ->

            val now = clock.instant()

            val claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .subject(id.toString())
                .claim("ver", requireNotNull(users.version(id)))
                .issuedAt(now)
                .expiresAt(now.plusSeconds(ttl))
                .id(UUID.randomUUID().toString())
                .build()

            val header = JwsHeader
                .with(MacAlgorithm.HS256)
                .build()

            val jwt = encoder.encode(
                JwtEncoderParameters.from(
                    header,
                    claims
                )
            )

            LoginResult(
                jwt.tokenValue,
                "Bearer",
                ttl
            )
        }
    }

    @Bean
    fun jwtDecoder(
        users: ActiveUserLookup
    ): JwtDecoder {

        val decoder = NimbusJwtDecoder
            .withSecretKey(key)
            .macAlgorithm(MacAlgorithm.HS256)
            .build()

        decoder.setJwtValidator(
            JwtValidators.createDefaultWithIssuer(
                issuer
            )
        )

        return JwtDecoder { raw ->

            val token = decoder.decode(raw)

            val id = runCatching {
                UUID.fromString(token.subject)
            }.getOrNull()

            if (
                id == null ||
                token.expiresAt == null ||
                users.version(id) != ((token.claims["ver"] as? Number)?.toLong() ?: 0L)
            ) {
                throw BadJwtException(
                    "Token inválido"
                )
            }

            token
        }
    }
}
