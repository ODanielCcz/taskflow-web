package com.danidev.taskflow.task.infrastructure.adapter.output.persistence

import com.danidev.taskflow.task.application.query.Filter
import com.danidev.taskflow.task.application.query.PagePosition
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource
import java.sql.Timestamp
import java.util.UUID

private val TRIGRAM = Regex("""[\p{L}\p{N}]{3}""")

/** One instance per statement. Both visibility paths use the same bound predicates. */
internal class DashboardSql(actor: UUID, private val filter: Filter, trash: Boolean?) {
    val params = MapSqlParameterSource("actor", actor)
    private val predicates = mutableListOf<String>()

    init {
        if (trash != null) predicates += if (trash) "deleted_at IS NOT NULL" else "deleted_at IS NULL"
        with(filter) {
            projectId?.let { bind("project", it, "t.project_id=:project") }
            if (unassigned) predicates += "t.project_id IS NULL"
            if (q.isNotBlank()) search(q.trim())
            priority?.let { bind("priority", it.name, "priority=:priority") }
            category?.let { bind("category", it.trim(), "category=:category") }
            tag?.let { bind("tag", it.trim(), ":tag=ANY(tags)") }
            dueBefore?.let { bind("before", it, "due_date<:before") }
            status?.let { bind("status", it.name, "status=:status") }
            on?.let { bind("day", it, "due_date=:day") }
            after?.let { bind("after", it, "due_date>:after") }
            agenda?.let {
                bind("agenda", it, "(due_date=:agenda OR (status='PENDING' AND (due_date IS NULL OR due_date<:agenda)))")
            }
        }
    }

    private fun search(term: String) {
        // A pattern without a complete trigram would scan the entire GIN index.
        if (!TRIGRAM.containsMatchIn(term)) {
            bind("q", term, "strpos(search_document,lower(:q))>0")
            return
        }
        val literal = term.replace("!", "!!").replace("%", "!%").replace("_", "!_")
        bind("q", "%$literal%", "search_document LIKE lower(:q) ESCAPE '!'")
    }

    private fun bind(name: String, value: Any, predicate: String) {
        params.addValue(name, value)
        predicates += predicate
    }

    private fun conditions() = predicates.joinToString("") { " AND $it" }

    private fun resume(position: PagePosition) {
        params.addValue("created", Timestamp.from(position.createdAt)).addValue("id", position.id)
        // PostgreSQL can start at the boundary even with mixed DESC/ASC directions.
        val later = "created_at<=:created AND (created_at<:created OR id>:id)"
        if (position.dueDate == null) predicates += later
        else bind("due", position.dueDate, "due_date>=:due AND (due_date>:due OR ($later))")
    }

    private fun order(prefix: String = ""): String {
        val schedule = if (filter.after == null) "" else "${prefix}due_date,"
        return "$schedule${prefix}created_at DESC,${prefix}id"
    }

    fun page(limit: Int, position: PagePosition? = null): String {
        val offset = filter.page.toLong() * filter.size
        params.addValue("limit", limit).addValue("offset", offset).addValue("cap", offset + limit)
        position?.let(::resume)
        val order = order()
        val where = conditions()
        val own = """SELECT id, created_at, due_date, 'OWNER' AS access_role FROM tasks t
                     WHERE owner_id=:actor$where ORDER BY $order LIMIT :cap"""
        val scope = if (filter.projectId == null) "" else " AND m.project_id=:project"
        // Each project contributes at most the number of rows needed for the merged page.
        // Excluding the owner also protects against a redundant membership.
        val candidates = if (filter.unassigned) own else """
            ($own)
            UNION ALL
            SELECT shared.* FROM project_members m
            CROSS JOIN LATERAL (
                SELECT id, created_at, due_date, m.role AS access_role FROM tasks t
                WHERE t.project_id=m.project_id AND t.owner_id<>:actor$where
                ORDER BY $order LIMIT :cap
            ) shared
            WHERE m.user_id=:actor$scope
        """
        // Fetch text and arrays only for the final page, within the same statement snapshot.
        return """
            WITH page AS (
                SELECT * FROM ($candidates) candidates ORDER BY $order LIMIT :limit OFFSET :offset
            )
            SELECT t.id, t.title, t.description, t.status, t.priority, t.category, t.due_date,
                   t.tags, t.project_id, t.recurrence, t.recurrence_anchor, t.owner_id, t.version, t.created_at, page.access_role
            FROM page JOIN tasks t ON t.id=page.id
            ORDER BY ${order("t.")}
        """
    }

    fun counters(): String {
        val counts = """
            count(*) FILTER (WHERE deleted_at IS NULL) AS total,
            count(*) FILTER (WHERE deleted_at IS NULL AND status='COMPLETED') AS completed,
            count(*) FILTER (WHERE deleted_at IS NULL AND due_date<:today AND status='PENDING') AS overdue,
            count(*) FILTER (WHERE deleted_at IS NULL AND due_date=:today AND status='COMPLETED') AS completed_today,
            count(*) FILTER (WHERE deleted_at IS NULL AND due_date>:today AND status='PENDING') AS upcoming,
            count(*) FILTER (WHERE deleted_at IS NOT NULL) AS trash,
            count(*) FILTER (WHERE deleted_at IS NULL AND priority='HIGH') AS high,
            count(*) FILTER (WHERE deleted_at IS NULL AND priority='LOW') AS low
        """
        if (filter.unassigned) return visible(counts)
        // For fields outside the covering indexes PostgreSQL can combine both bitmaps and visit
        // each heap page once. The single tasks relation also counts redundant memberships once.
        if (filter.q.isNotBlank() || filter.tag != null || filter.category != null) {
            return """
                SELECT $counts FROM tasks t
                WHERE (t.owner_id=:actor OR (
                    t.project_id IS NOT NULL AND t.project_id=ANY(ARRAY(
                        SELECT m.project_id FROM project_members m WHERE m.user_id=:actor
                    ))
                ))${conditions()}
            """
        }
        // The two visibility paths are disjoint. Each emits one row from its covering index.
        return """
            SELECT sum(total) AS total, sum(completed) AS completed, sum(overdue) AS overdue,
                   sum(completed_today) AS completed_today, sum(upcoming) AS upcoming,
                   sum(trash) AS trash, sum(high) AS high, sum(low) AS low
            FROM (${visible(counts)}) parts
        """
    }

    fun visible(columns: String): String {
        val where = conditions()
        val own = "SELECT $columns FROM tasks t WHERE owner_id=:actor$where"
        if (filter.unassigned) return own
        return """
            $own
            UNION ALL
            SELECT $columns FROM tasks t JOIN project_members m ON m.project_id=t.project_id
            WHERE m.user_id=:actor AND t.owner_id<>:actor$where
        """
    }
}
