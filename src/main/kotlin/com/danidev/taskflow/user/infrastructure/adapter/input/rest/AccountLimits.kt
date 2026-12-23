package com.danidev.taskflow.user.infrastructure.adapter.input.rest

import com.danidev.taskflow.infrastructure.AttemptBuckets
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.stereotype.Component
import org.springframework.web.method.HandlerMethod
import org.springframework.web.servlet.HandlerInterceptor
import org.springframework.web.servlet.config.annotation.InterceptorRegistry
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer
import java.util.UUID

@Target(AnnotationTarget.FUNCTION)
annotation class ConfirmsPassword

@Component
class AccountLimits(private val limits: AttemptBuckets) :
    WebMvcConfigurer, HandlerInterceptor {
    override fun addInterceptors(registry: InterceptorRegistry) {
        registry.addInterceptor(this)
    }

    override fun preHandle(request: HttpServletRequest, response: HttpServletResponse, handler: Any): Boolean {
        if (handler !is HandlerMethod || !handler.hasMethodAnnotation(ConfirmsPassword::class.java)) return true
        val actor = UUID.fromString(request.userPrincipal?.name ?: return false)
        if (limits.attempts("confirm:$actor") > 10) {
            limits.audit(actor, "CONFIRM_THROTTLED")
            response.setHeader("Retry-After", "60")
            response.status = 429
            return false
        }
        request.setAttribute("confirmActor", actor)
        return true
    }

    override fun afterCompletion(
        request: HttpServletRequest, response: HttpServletResponse, handler: Any, ex: Exception?
    ) {
        val actor = request.getAttribute("confirmActor") as? UUID ?: return
        if (response.status == 403) limits.audit(actor, "CONFIRM_DENIED")
    }
}
