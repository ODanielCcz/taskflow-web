package com.danidev.taskflow.task.application.organization.tags

import com.danidev.taskflow.task.application.organization.OrganizationSession
import com.danidev.taskflow.task.application.organization.requireChange
import com.danidev.taskflow.task.domain.TagFields
import java.util.UUID

class Tags(
    private val session: OrganizationSession,
    private val tags: TagRepository,
) {
    fun list() = tags.list(session.actor)

    fun create(fields: TagFields) = session.write { owner ->
        tags.create(owner, fields.normalized())
    }

    fun update(tag: UUID, fields: TagFields) = session.write { owner ->
        requireChange(tags.update(owner, tag, fields.normalized()))
    }
}
