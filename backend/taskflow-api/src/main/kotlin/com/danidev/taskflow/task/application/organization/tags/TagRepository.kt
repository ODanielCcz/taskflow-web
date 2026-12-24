package com.danidev.taskflow.task.application.organization.tags

import com.danidev.taskflow.task.domain.TagFields
import java.util.UUID

data class TagView(val id: UUID, val ownerId: UUID, val name: String, val color: String)

interface TagRepository {
    fun list(actor: UUID): List<TagView>
    fun create(owner: UUID, fields: TagFields): UUID
    fun update(owner: UUID, tag: UUID, fields: TagFields): Boolean
}
