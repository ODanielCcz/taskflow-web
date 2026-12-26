package com.danidev.taskflow.architecture

import com.tngtech.archunit.core.importer.ClassFileImporter
import com.tngtech.archunit.core.importer.ImportOption
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses
import org.junit.jupiter.api.Test
import org.springframework.scheduling.annotation.Scheduled

class NotificationsArchitectureTest {
    @Test
    fun `business logic and published contracts are independent of the telemetry SDK`() {
        noClasses().that().resideInAnyPackage("..domain..", "..application..", "..api..")
            .should().dependOnClassesThat().resideInAnyPackage("io.opentelemetry..", "..transport.telemetry..")
            .check(production)
    }

    private companion object {
        val production = ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.danidev.taskflow")
    }

    @Test
    fun `the service has no dependency on API modules or JPA`() {
        noClasses().should().dependOnClassesThat().resideInAnyPackage(
            "com.danidev.taskflow.user..", "com.danidev.taskflow.task..", "com.danidev.taskflow.auth..",
            "com.danidev.taskflow.delivery..", "jakarta.persistence..", "org.hibernate..", "org.springframework.data.jpa..",
        ).check(production)
    }

    @Test
    fun `application and domain do not know frameworks or transports`() {
        noClasses().that().resideInAnyPackage("..domain..", "..application..").should().dependOnClassesThat()
            .resideInAnyPackage(
                "..infrastructure..", "org.springframework..", "java.sql..", "javax.sql..", "java.net..", "jakarta..",
                "com.rabbitmq..", "tools.jackson..", "io.micrometer..",
            ).check(production)
        noClasses().that().resideInAPackage("..domain..").should().dependOnClassesThat()
            .resideInAPackage("..application..").check(production)
    }

    @Test
    fun `scheduled jobs and consumers never reach output adapters directly`() {
        methods().that().areAnnotatedWith(Scheduled::class.java)
            .should().beDeclaredInClassesThat().resideInAPackage("..adapter.input..").check(production)
        noClasses().that().resideInAPackage("..adapter.input..")
            .should().dependOnClassesThat().resideInAnyPackage("..adapter.output..", "..port.output..")
            .check(production)
    }

    @Test
    fun `the queue persists delivery decisions without interpreting authorization responses`() {
        noClasses().that().resideInAPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().haveFullyQualifiedName(
                "com.danidev.taskflow.notification.application.port.output.Authorization",
            ).check(production)
    }

    @Test
    fun `publishing receipts owns retry policy outside persistence`() {
        noClasses().that().resideInAPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().haveFullyQualifiedName(
                "com.danidev.taskflow.notification.application.ReceiptOutcome",
            ).check(production)
    }

    @Test
    fun `persistence and network transports are isolated from each other`() {
        val boundaries = mapOf(
            "..adapter.output.persistence.." to arrayOf("org.springframework.jdbc..", "org.springframework.transaction..", "java.sql.."),
            "..adapter.output.http.." to arrayOf("java.net.http.."),
        )
        noClasses().that().resideOutsideOfPackages("..adapter.output.mail..", "..transport.mail..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "org.springframework.mail..", "jakarta.mail..", "org.eclipse.angus..", "..transport.mail..",
            ).check(production)
        noClasses().that().resideOutsideOfPackages("..adapter.input.messaging..", "..transport.amqp..")
            .should().dependOnClassesThat().resideInAnyPackage("com.rabbitmq..", "..transport.amqp..")
            .check(production)
        for ((owner, packages) in boundaries) {
            noClasses().that().resideOutsideOfPackage(owner).should().dependOnClassesThat()
                .resideInAnyPackage(*packages).check(production)
        }
    }
}
