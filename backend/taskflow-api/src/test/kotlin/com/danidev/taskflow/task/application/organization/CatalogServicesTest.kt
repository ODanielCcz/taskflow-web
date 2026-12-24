package com.danidev.taskflow.task.application.organization

import com.danidev.taskflow.shared.application.port.output.CurrentUser
import com.danidev.taskflow.task.application.organization.projects.ProjectRepository
import com.danidev.taskflow.task.application.organization.projects.ProjectSummary
import com.danidev.taskflow.task.application.organization.projects.Projects
import com.danidev.taskflow.task.application.organization.tags.TagRepository
import com.danidev.taskflow.task.application.organization.tags.TagView
import com.danidev.taskflow.task.application.organization.tags.Tags
import com.danidev.taskflow.task.domain.ProjectFields
import com.danidev.taskflow.task.domain.TagFields
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class CatalogServicesTest {
    private val actor = UUID.randomUUID()
    private val id = UUID.randomUUID()
    private var writer: UUID? = null
    private val session = OrganizationSession(CurrentUser { actor }, object : OrganizationTransaction {
        override fun <T : Any> run(actor: UUID, work: () -> T): T {
            check(writer == null)
            writer = actor
            return try {
                work()
            } finally {
                writer = null
            }
        }
    })

    @Test
    fun `projects read without a write and normalize fields inside the actor transaction`() {
        val projects = Projects(session, object : ProjectRepository {
            override fun list(actor: UUID): List<ProjectSummary> {
                assertEquals(this@CatalogServicesTest.actor, actor)
                assertNull(writer)
                return emptyList()
            }
            override fun create(owner: UUID, fields: ProjectFields): UUID {
                assertEquals(actor, owner)
                assertEquals(owner, writer)
                assertEquals(ProjectFields("Curso", "#AABB00"), fields)
                return id
            }
            override fun update(owner: UUID, project: UUID, fields: ProjectFields, archived: Boolean) = false
        })
        assertEquals(emptyList(), projects.list())
        assertEquals(id, projects.create(ProjectFields("  Curso  ", "#aabb00")))
        assertFailsWith<OrganizationMissing> { projects.update(id, ProjectFields("Curso"), false) }
        assertNull(writer)
    }

    @Test
    fun `tags use their own repository and report a missing update consistently`() {
        val tags = Tags(session, object : TagRepository {
            override fun list(actor: UUID): List<TagView> {
                assertNull(writer)
                return listOf(TagView(id, actor, "Casa", "#DDFF00"))
            }
            override fun create(owner: UUID, fields: TagFields): UUID {
                assertEquals(actor, owner)
                assertEquals(owner, writer)
                assertEquals(TagFields("Casa", "#DDFF00"), fields)
                return id
            }
            override fun update(owner: UUID, tag: UUID, fields: TagFields) = false
        })
        assertEquals(actor, tags.list().single().ownerId)
        assertEquals(id, tags.create(TagFields(" Casa ", "#ddff00")))
        assertFailsWith<OrganizationMissing> { tags.update(id, TagFields("Casa")) }
        assertNull(writer)
    }
}
