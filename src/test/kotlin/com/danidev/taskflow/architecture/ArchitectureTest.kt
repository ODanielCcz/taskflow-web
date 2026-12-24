package com.danidev.taskflow.architecture

import com.tngtech.archunit.core.importer.ClassFileImporter
import com.tngtech.archunit.core.importer.ImportOption
import com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses
import org.junit.jupiter.api.Test

class ArchitectureTest {
    private companion object {
        val production = ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.danidev.taskflow")
    }

    @Test
    fun `domain does not depend on use cases or adapters`() {
        noClasses().that().resideInAPackage("..domain..")
            .should().dependOnClassesThat().resideInAnyPackage("..application..", "..infrastructure..")
            .check(production)
    }

    @Test
    fun `core remains independent of frameworks and persistence`() {
        noClasses().that().resideInAnyPackage("..domain..", "..application..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "..infrastructure..", "org.springframework..", "jakarta.persistence..",
                "org.hibernate..", "java.sql..", "jakarta.servlet.."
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
    fun `auth does not access user infrastructure classes`() {
        noClasses().that().resideInAPackage("com.danidev.taskflow.auth..")
            .should().dependOnClassesThat().resideInAPackage("com.danidev.taskflow.user.infrastructure..")
            .check(production)
    }

    @Test
    fun `input adapters never access persistence directly`() {
        noClasses().that().resideInAPackage("..adapter.input..")
            .should().dependOnClassesThat().resideInAnyPackage(
                "..adapter.output.persistence..", "jakarta.persistence..", "org.hibernate..", "org.springframework.jdbc.."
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
    fun `persistence uses JDBC without an ORM`() {
        noClasses().should().dependOnClassesThat().resideInAnyPackage(
            "jakarta.persistence..", "org.hibernate..", "org.springframework.data.jpa..", "org.springframework.orm.jpa.."
        ).check(production)
    }
}
