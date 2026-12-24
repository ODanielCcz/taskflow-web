package com.danidev.taskflow.support

import org.testcontainers.containers.PostgreSQLContainerProvider
import org.testcontainers.postgresql.PostgreSQLContainer

/** Only container startup can retry when Docker assigns a busy host port. */
class TestPostgresProvider : PostgreSQLContainerProvider() {
    override fun supports(databaseType: String) = databaseType == "taskflowpg"

    override fun newInstance(tag: String): PostgreSQLContainer =
        PostgreSQLContainer("postgres:$tag").withStartupAttempts(3)
}
