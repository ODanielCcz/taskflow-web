package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.Details
import com.danidev.taskflow.task.application.Subtask
import com.danidev.taskflow.task.application.exception.TaskNotFoundException
import com.danidev.taskflow.task.application.port.output.PlanningRepository
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

@Component
@Transactional
class JdbcPlanning(private val db: JdbcTemplate) : PlanningRepository {
    private fun lock(owner: UUID, id: UUID) {
        db.lockVisibleTask(owner, id)
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    override fun details(owner: UUID, id: UUID): Details {
        val (plan, task) = db.query(
            """SELECT id, title, description, status, version, priority, due_date, category,
                      tags, project_id, recurrence,
                      (owner_id=? OR EXISTS (
                          SELECT FROM project_members m WHERE m.project_id=t.project_id AND m.user_id=? AND m.role='EDITOR'
                      )) AS editable
               FROM tasks t WHERE id=? AND $VISIBLE AND deleted_at IS NULL""",
            { row, _ -> row.readPlan().let { it to row.summary(it) } }, owner, owner, id, owner, owner,
        ).singleOrNull() ?: throw TaskNotFoundException(id)
        val items = db.query(
            "SELECT id, title, done FROM subtasks WHERE task_id=? ORDER BY title, id",
            { row, _ -> Subtask(row.getObject("id", UUID::class.java), row.getString("title"), row.getBoolean("done")) },
            id,
        )
        return Details(plan, items, task)
    }

    override fun add(owner: UUID, id: UUID, title: String): UUID {
        lock(owner, id)
        val item = UUID.randomUUID()
        db.update("INSERT INTO subtasks(id,task_id,title) VALUES (?,?,?)", item, id, title)
        return item
    }

    override fun check(owner: UUID, id: UUID, item: UUID, done: Boolean) {
        lock(owner, id)
        val count = db.update("UPDATE subtasks SET done=? WHERE task_id=? AND id=?", done, id, item)
        if (count == 0) throw TaskNotFoundException(item)
    }

    override fun remove(owner: UUID, id: UUID, item: UUID) {
        lock(owner, id)
        val count = db.update("DELETE FROM subtasks WHERE task_id=? AND id=?", id, item)
        if (count == 0) throw TaskNotFoundException(item)
    }

    override fun restore(owner: UUID, id: UUID) {
        db.lockVisibleTask(owner, id, trash = true)
        db.update("UPDATE tasks SET deleted_at=NULL WHERE id=?", id)
    }
}
