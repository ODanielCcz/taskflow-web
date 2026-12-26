package com.danidev.taskflow.task.infrastructure.adapter.output.persistence.organization

import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import com.danidev.taskflow.task.application.TaskPermissions
import com.danidev.taskflow.task.application.organization.OrganizationConflict
import com.danidev.taskflow.task.application.organization.collaboration.*
import com.danidev.taskflow.task.domain.ProjectRole
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

@Repository
class JdbcCollaboration(private val db: JdbcTemplate) : CollaborationRepository, ExpiredRecords {
    override fun purgeExpired() {
        db.update("DELETE FROM project_invitations WHERE expires_at <= now()")
    }

    override fun members(actor: UUID, project: UUID) = db.query(
        """WITH visible AS (
               SELECT id, owner_id FROM projects p WHERE id=? AND (owner_id=? OR EXISTS (
                   SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=?
               ))
           ), people AS (
               SELECT owner_id AS user_id, 'OWNER' AS role FROM visible
               UNION ALL
               SELECT user_id, role FROM project_members m JOIN visible p ON p.id=m.project_id
           )
           SELECT u.id, u.name, role, visible.owner_id FROM people JOIN users u ON u.id=user_id CROSS JOIN visible
           ORDER BY (role='OWNER') DESC, lower(u.name), u.id""",
        { row, _ ->
            val id = row.getObject("id", UUID::class.java)
            val owner = row.getObject("owner_id", UUID::class.java)
            val role = ProjectRole.valueOf(row.getString("role"))
            Member(id, row.getString("name"), role, TaskPermissions.member(actor == owner, role, id == actor))
        }, project, actor, actor,
    )

    override fun changeRole(owner: UUID, project: UUID, user: UUID, role: ProjectRole) = db.update(
        """UPDATE project_members m SET role=? FROM projects p
           WHERE m.project_id=p.id AND m.project_id=? AND m.user_id=? AND p.owner_id=?""",
        role.name, project, user, owner,
    ) == 1

    override fun remove(actor: UUID, project: UUID, user: UUID) = db.update(
        """DELETE FROM project_members m USING projects p
           WHERE m.project_id=p.id AND m.project_id=? AND m.user_id=? AND (p.owner_id=? OR m.user_id=?)""",
        project, user, actor, actor,
    ) == 1

    override fun sent(owner: UUID, project: UUID): List<SentInvitation>? = db.query(
        """SELECT i.id, i.email, i.role, i.expires_at
           FROM projects p LEFT JOIN project_invitations i ON p.id=i.project_id AND i.expires_at>now()
           WHERE p.id=? AND p.owner_id=?
           ORDER BY i.expires_at, i.id""",
        { row, _ ->
            row.getObject("id", UUID::class.java)?.let { id ->
                SentInvitation(
                    id, row.getString("email"), ProjectRole.valueOf(row.getString("role")),
                    row.getTimestamp("expires_at").toInstant(),
                )
            }
        }, project, owner,
    ).takeIf { it.isNotEmpty() }?.filterNotNull()

    override fun received(actor: UUID) = db.query(
        """SELECT i.id, i.project_id, p.name, owner.name AS owner_name, i.role, i.expires_at
           FROM project_invitations i JOIN projects p ON p.id=i.project_id
           JOIN users owner ON owner.id=p.owner_id
           JOIN users recipient ON recipient.email=i.email
           WHERE recipient.id=? AND recipient.verified AND i.expires_at>now() AND NOT p.archived
           ORDER BY i.expires_at, i.id""",
        { row, _ ->
            ReceivedInvitation(
                row.getObject("id", UUID::class.java),
                row.getObject("project_id", UUID::class.java),
                row.getString("name"),
                row.getString("owner_name"),
                ProjectRole.valueOf(row.getString("role")),
                row.getTimestamp("expires_at").toInstant(),
            )
        }, actor,
    )

    override fun lockOwned(owner: UUID, project: UUID) = db.query(
        "SELECT archived FROM projects WHERE id=? AND owner_id=? FOR UPDATE",
        { row, _ -> Destination(row.getBoolean("archived")) }, project, owner,
    ).singleOrNull()

    override fun includes(project: UUID, email: String) = db.queryForObject(
        """SELECT EXISTS (
               SELECT 1 FROM users u JOIN projects p ON p.id=?
               WHERE u.email=? AND (u.id=p.owner_id OR EXISTS (
                   SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=u.id
               ))
           )""",
        Boolean::class.java, project, email,
    ) == true

    override fun invite(project: UUID, email: String, role: ProjectRole): UUID = db.query(
        """INSERT INTO project_invitations(id, project_id, email, role) VALUES (?,?,?,?)
           ON CONFLICT (project_id,email) DO UPDATE
           SET id=excluded.id, role=excluded.role, expires_at=excluded.expires_at
           WHERE project_invitations.expires_at<=clock_timestamp() RETURNING id""",
        { row, _ -> row.getObject("id", UUID::class.java) }, UUID.randomUUID(), project, email, role.name,
    ).singleOrNull() ?: throw OrganizationConflict("Ya existe una invitación pendiente para ese correo.")

    override fun lockForAcceptance(actor: UUID, invitation: UUID) = db.query(
        """SELECT p.archived FROM project_invitations i
           JOIN projects p ON p.id=i.project_id
           JOIN users u ON u.email=i.email
           WHERE i.id=? AND u.id=? AND u.verified AND i.expires_at>now() FOR UPDATE OF p""",
        { row, _ -> Destination(row.getBoolean("archived")) }, invitation, actor,
    ).singleOrNull()

    override fun accept(actor: UUID, invitation: UUID) = db.update(
        """WITH accepted AS (
               DELETE FROM project_invitations i USING users u
               WHERE i.id=? AND u.id=? AND u.email=i.email AND u.verified AND i.expires_at>clock_timestamp()
               RETURNING i.project_id, i.role
           )
           INSERT INTO project_members(project_id, user_id, role)
           SELECT project_id, ?, role FROM accepted""",
        invitation, actor, actor,
    ) == 1

    override fun withdraw(actor: UUID, invitation: UUID) = db.update(
        """DELETE FROM project_invitations i USING projects p, users u
           WHERE i.id=? AND i.project_id=p.id AND u.id=?
           AND (p.owner_id=u.id OR (u.verified AND u.email=i.email))""",
        invitation, actor,
    ) == 1
}
