package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.application.exception.RequestKeyConflict
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.Completion
import com.danidev.taskflow.task.application.port.output.TaskRepository
import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.application.result.TaskResult
import com.danidev.taskflow.task.domain.ProjectRole
import com.danidev.taskflow.task.domain.Task
import com.danidev.taskflow.task.domain.TaskStatus
import java.security.MessageDigest
import java.sql.Timestamp
import java.util.UUID
import org.springframework.dao.DuplicateKeyException
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.jdbc.support.SqlArrayValue
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Transactional
import tools.jackson.databind.json.JsonMapper

@Repository
class JdbcTaskRepository(private val db: JdbcTemplate) : TaskRepository {
    private val lists = NamedParameterJdbcTemplate(db)

    private companion object {
        val json = JsonMapper()
        const val COLUMNS = """id, owner_id, title, description, status, priority, due_date, category, tags, created_at,
                   project_id, recurrence, recurrence_anchor, version"""
        const val ACTIVE = "SELECT $COLUMNS FROM tasks WHERE $VISIBLE AND deleted_at IS NULL"
        val mapper = RowMapper<Task> { row, _ ->
            Task.restore(
                id = row.getObject("id", UUID::class.java),
                ownerId = row.getObject("owner_id", UUID::class.java),
                title = row.getString("title"),
                description = row.getString("description"),
                createdAt = row.getTimestamp("created_at").toInstant(),
                status = TaskStatus.valueOf(row.getString("status")),
                plan = row.readPlan(),
                version = row.getLong("version"),
                anchor = row.getInt("recurrence_anchor").takeUnless { row.wasNull() },
            )
        }
        val results = RowMapper<TaskResult> { row, index ->
            TaskProjectionMapper.instance.result(requireNotNull(mapper.mapRow(row, index)), row.taskCapabilities())
        }
    }

    override fun readById(id: UUID, ownerId: UUID): TaskResult? =
        db.query(
            """SELECT $COLUMNS, $ACCESS_ROLE FROM tasks t WHERE id=? AND $VISIBLE AND deleted_at IS NULL""",
            results, ownerId, ownerId, id, ownerId, ownerId,
        ).singleOrNull()

    override fun search(ownerId: UUID, status: TaskStatus?, page: Int, size: Int): List<TaskResult> {
        val sql = DashboardSql(ownerId, Filter(status = status, page = page, size = size), trash = false)
        return lists.query(sql.page(size), sql.params, results)
    }

    @Transactional
    override fun create(actor: UUID, projectId: UUID?, key: UUID?, build: (UUID) -> Task): UUID {
        val owner = projectId?.let { db.projectOwner(it, actor) } ?: actor
        val task = build(owner)
        check(task.ownerId == owner && task.plan.projectId == projectId)
        if (key != null) reserve(actor, key, task)?.let { return it }
        db.recordActor(actor)
        persist(task)
        return task.id
    }

    // The unique key serializes retries. The deferred FK rolls the reservation back if insertion fails.
    private fun reserve(actor: UUID, key: UUID, task: Task): UUID? {
        val plan = task.plan
        val fields = listOf(task.title, task.description, plan.priority.name, plan.dueDate?.toString(),
            plan.category, plan.tags.sorted(), plan.projectId?.toString(), plan.recurrence?.name)
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(fields))
        val claimed = db.update(
            """INSERT INTO task_creations(actor_id,request_key,task_id,fingerprint)
               VALUES (?,?,?,?) ON CONFLICT (actor_id,request_key) DO NOTHING""",
            actor, key, task.id, fingerprint,
        )
        if (claimed == 1) return null
        return db.query(
            """SELECT task_id FROM task_creations JOIN tasks ON task_id=tasks.id
               WHERE actor_id=? AND request_key=? AND fingerprint=? AND $VISIBLE""",
            { row, _ -> row.getObject("task_id", UUID::class.java) }, actor, key, fingerprint, actor, actor,
        ).singleOrNull() ?: throw RequestKeyConflict()
    }

    @Transactional
    override fun save(task: Task) {
        db.recordActor(task.ownerId)
        persist(task)
    }

    private fun persist(task: Task, previous: UUID? = null) {
        val plan = task.plan
        // An upsert may update an active row of the same owner only. Restoration is a separate use case.
        val saved = db.update(
            """INSERT INTO tasks (id, owner_id, created_at, title, description, status, priority, due_date, category, tags,
                   project_id, recurrence, recurrence_anchor, occurrence_of, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (id) DO UPDATE SET
                   title=EXCLUDED.title, description=EXCLUDED.description, status=EXCLUDED.status,
                   priority=EXCLUDED.priority, due_date=EXCLUDED.due_date,
                   category=EXCLUDED.category, tags=EXCLUDED.tags, project_id=EXCLUDED.project_id,
                   recurrence=EXCLUDED.recurrence, recurrence_anchor=EXCLUDED.recurrence_anchor
               WHERE tasks.owner_id=EXCLUDED.owner_id AND tasks.deleted_at IS NULL AND tasks.version=EXCLUDED.version""",
            task.id, task.ownerId, Timestamp.from(task.createdAt), task.title, task.description, task.status.name,
            plan.priority.name, plan.dueDate, plan.category, SqlArrayValue("text", *plan.tags.toTypedArray()),
            plan.projectId, plan.recurrence?.name, task.monthlyAnchor, previous, task.version,
        )
        if (saved != 1) throw DuplicateKeyException("Task ID is already in use")
    }

    @Transactional
    override fun update(id: UUID, ownerId: UUID, change: (Task) -> Unit) {
        val (task, role) = lock(id, ownerId)
        val original = task.plan.projectId
        change(task)
        val target = task.plan.projectId
        if (target != original) {
            TaskPermissions.requireReassignment(role)
            if (target != null) db.projectOwner(target, ownerId, moving = true)
        }
        persist(task)
    }

    @Transactional
    override fun complete(id: UUID, actor: UUID, transition: (Task) -> Completion) {
        val (task) = lock(id, actor)
        val (event, next) = transition(task)
        check(event.taskId == task.id && task.status == TaskStatus.COMPLETED)
        persist(task)
        if (next != null) persist(next, task.id)
        db.update("INSERT INTO task_event_outbox(kind,task_id) VALUES ('TASK_COMPLETED',?)", event.taskId)
    }

    private fun lock(id: UUID, actor: UUID): Pair<Task, ProjectRole> {
        val task = db.query("$ACTIVE AND id=? FOR UPDATE", mapper, actor, actor, id).singleOrNull()
            ?: throw TaskNotFoundException(id)
        val role = db.lockedRole(actor, task.ownerId, task.plan.projectId, id)
        TaskPermissions.requireEdit(role)
        db.recordActor(actor)
        return task to role
    }

    @Transactional
    override fun deleteById(id: UUID, ownerId: UUID): Boolean {
        try {
            db.lockVisibleTask(ownerId, id)
        } catch (_: TaskNotFoundException) {
            return false
        }
        return db.update("UPDATE tasks SET deleted_at=now() WHERE id=?", id) == 1
    }
}
