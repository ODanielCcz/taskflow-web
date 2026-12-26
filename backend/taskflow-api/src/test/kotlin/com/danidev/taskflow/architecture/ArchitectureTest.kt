package com.danidev.taskflow.architecture

import com.tngtech.archunit.core.importer.ClassFileImporter
import com.tngtech.archunit.core.importer.ImportOption
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses
import com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices
import org.junit.jupiter.api.Test
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.web.bind.annotation.RestController

class ArchitectureTest {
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
    fun `other modules consume only the published user API`() {
        classes().that().resideInAPackage("com.danidev.taskflow.user..")
            .and().resideOutsideOfPackage("com.danidev.taskflow.user.api..")
            .should().onlyHaveDependentClassesThat().resideInAPackage("com.danidev.taskflow.user..")
            .check(production)
    }

    @Test
    fun `the shared module has no feature dependencies`() {
        noClasses().that().resideInAPackage("com.danidev.taskflow.shared..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "com.danidev.taskflow.user..", "com.danidev.taskflow.task..", "com.danidev.taskflow.auth..",
                "com.danidev.taskflow.delivery.."
            ).check(production)
    }

    @Test
    fun `adapters and configuration are private to their owning module`() {
        for (feature in listOf("auth", "shared", "task", "user", "delivery")) {
            classes().that().resideInAPackage("com.danidev.taskflow.$feature.infrastructure..")
                .should().onlyHaveDependentClassesThat().resideInAPackage("com.danidev.taskflow.$feature..")
                .check(production)
        }
    }

    @Test
    fun `organization controllers call use cases instead of their storage contracts`() {
        classes().that().areInterfaces().and().resideInAPackage("..application.organization..")
            .should().onlyHaveDependentClassesThat().resideOutsideOfPackage("..adapter.input..")
            .check(production)
    }

    @Test
    fun `HTTP endpoints and scheduled jobs belong to input adapters`() {
        classes().that().areAnnotatedWith(RestController::class.java)
            .should().resideInAPackage("..adapter.input.rest..").check(production)
        methods()
            .that().areAnnotatedWith(Scheduled::class.java)
            .should().beDeclaredInClassesThat().resideInAPackage("..adapter.input..")
            .check(production)
    }

    @Test
    fun `only persistence adapters use JDBC`() {
        noClasses().that().resideOutsideOfPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "java.sql..", "javax.sql..", "org.springframework.jdbc.."
            ).check(production)
    }

    @Test
    fun `task use cases request focused ports`() {
        noClasses().that().resideInAPackage("..task.application.service..")
            .should().dependOnClassesThat().haveFullyQualifiedName(
                "com.danidev.taskflow.task.application.port.output.TaskRepository"
            ).check(production)
    }

    @Test
    fun `top level modules have no circular dependencies`() {
        slices().matching("com.danidev.taskflow.(*)..")
            .should().beFreeOfCycles()
            .check(production)
    }

    @Test
    fun `controllers do not depend on JDBC regardless of their package`() {
        noClasses().that().areAnnotatedWith(RestController::class.java)
            .should().dependOnClassesThat().resideInAnyPackage(
                "..adapter.output.persistence..", "org.springframework.jdbc..", "java.sql..", "javax.sql.."
            ).check(production)
        noClasses().that().areAnnotatedWith(RestController::class.java)
            .should().dependOnClassesThat().haveSimpleNameStartingWith("Jdbc")
            .check(production)
    }

    @Test
    fun `organization use cases do not depend on each other`() {
        slices().matching("com.danidev.taskflow.task.application.organization.(*)..")
            .should().notDependOnEachOther()
            .check(production)
    }

    @Test
    fun `activity queries do not require write transactions`() {
        noClasses().that().resideInAPackage("..task.application.organization.activity..")
            .should().dependOnClassesThat().resideInAPackage("..task.application.organization")
            .check(production)
    }

    @Test
    fun `domain does not depend on use cases or adapters`() {
        noClasses().that().resideInAPackage("..domain..")
            .should().dependOnClassesThat().resideInAnyPackage("..application..", "..infrastructure..")
            .check(production)
    }

    @Test
    fun `core remains independent of frameworks and persistence`() {
        noClasses().that().resideInAnyPackage("..domain..", "..application..", "com.danidev.taskflow.user.api..", "com.danidev.taskflow.task.api..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "..infrastructure..", "org.springframework..", "jakarta.persistence..",
                "org.hibernate..", "java.sql..", "javax.sql..", "jakarta.servlet..", "jakarta.validation..",
                "com.fasterxml.jackson..", "tools.jackson.."
            ).check(production)
    }

    @Test
    fun `task ownership does not couple tasks to auth or user implementations`() {
        noClasses().that().resideInAPackage("com.danidev.taskflow.task..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "com.danidev.taskflow.auth..", "com.danidev.taskflow.user.."
            ).check(production)
    }

    @Test
    fun `only authentication adapters and configuration need identity lookups`() {
        classes().that().resideInAPackage("com.danidev.taskflow.user.api..")
            .and().doNotHaveFullyQualifiedName("com.danidev.taskflow.user.api.NotificationRecipient")
            .should().onlyHaveDependentClassesThat().resideInAnyPackage(
                "com.danidev.taskflow.user..", "com.danidev.taskflow.auth.infrastructure.."
            ).check(production)
    }

    @Test
    fun `only the delivery adapter can look up opted in mail recipients`() {
        classes().that().haveFullyQualifiedName("com.danidev.taskflow.user.api.NotificationRecipient")
            .should().onlyHaveDependentClassesThat().resideInAnyPackage(
                "com.danidev.taskflow.user..", "com.danidev.taskflow.delivery.infrastructure.adapter.output..",
            ).check(production)
    }

    @Test
    fun `the delivery module consumes only the public contracts of tasks and users`() {
        classes().that().resideInAPackage("com.danidev.taskflow.task..")
            .and().resideOutsideOfPackage("com.danidev.taskflow.task.api..")
            .should().onlyHaveDependentClassesThat().resideInAPackage("com.danidev.taskflow.task..")
            .check(production)
        noClasses().that().resideInAPackage("com.danidev.taskflow.delivery..")
            .should().dependOnClassesThat().resideInAPackage("com.danidev.taskflow.auth..")
            .check(production)
        classes().that().resideInAPackage("com.danidev.taskflow.task.api..")
            .should().onlyHaveDependentClassesThat().resideInAnyPackage(
                "com.danidev.taskflow.task..", "com.danidev.taskflow.delivery..",
            ).check(production)
    }

    @Test
    fun `the event source never depends on the internal delivery API`() {
        classes().that().resideInAPackage("com.danidev.taskflow.delivery..")
            .should().onlyHaveDependentClassesThat().resideInAPackage("com.danidev.taskflow.delivery..")
            .check(production)
        noClasses().that().resideInAPackage("com.danidev.taskflow.task..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "org.springframework.mail..", "jakarta.mail..", "org.eclipse.angus..",
            ).check(production)
    }

    @Test
    fun `SMTP for reminders and notification persistence are outside the API`() {
        noClasses().should().resideInAPackage("com.danidev.taskflow.notification..").check(production)
        noClasses().that().resideOutsideOfPackages("..user.infrastructure.adapter.output..", "..transport.mail..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "org.springframework.mail..", "jakarta.mail..", "org.eclipse.angus..", "..transport.mail..",
            )
            .check(production)
        noClasses().that().resideOutsideOfPackages("..adapter.output.messaging..", "..transport.amqp..")
            .should().dependOnClassesThat().resideInAnyPackage("com.rabbitmq..", "..transport.amqp..").check(production)
    }

    @Test
    fun `user and authentication remain independent of tasks`() {
        noClasses().that().resideInAnyPackage(
            "com.danidev.taskflow.auth..", "com.danidev.taskflow.user.."
        ).should().dependOnClassesThat().resideInAPackage("com.danidev.taskflow.task..")
            .check(production)
    }

    @Test
    fun `input adapters never access persistence directly`() {
        noClasses().that().resideInAPackage("..adapter.input..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "..adapter.output..", "..port.output..", "jakarta.persistence..", "org.hibernate..", "org.springframework.jdbc.."
            ).check(production)
    }

    @Test
    fun `persistence has no HTTP knowledge or implicit user context`() {
        noClasses().that().resideInAPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "org.springframework.web..", "org.springframework.http..",
                "org.springframework.security..", "jakarta.servlet.."
            ).check(production)
        noClasses().that().resideInAPackage("..task.infrastructure.adapter.output..")
            .should().dependOnClassesThat().haveFullyQualifiedName(
                "com.danidev.taskflow.shared.application.port.output.CurrentUser"
            ).check(production)
    }

    @Test
    fun `generated mappers stay in adapters and the policy stays independent`() {
        noClasses().that().resideOutsideOfPackage("..adapter..")
            .should().dependOnClassesThat().resideInAPackage("org.mapstruct..").check(production)
        classes().that().haveSimpleNameEndingWith("MapperImpl")
            .should().resideInAPackage("..adapter..").check(production)
        noClasses().that().resideInAPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().haveSimpleName("TaskAccessDenied").check(production)
        noClasses().that().resideInAPackage("..adapter.output.persistence..")
            .should().dependOnClassesThat().haveSimpleName("ProjectClosed").check(production)
    }

    @Test
    fun `persistence uses JDBC without an ORM`() {
        noClasses().should().dependOnClassesThat().resideInAnyPackage(
            "jakarta.persistence..", "org.hibernate..", "org.springframework.data.jpa..", "org.springframework.orm.jpa.."
        ).check(production)
    }
}
