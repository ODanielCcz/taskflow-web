package com.danidev.taskflow.user.preferences.infrastructure.adapter.output.persistence

import com.danidev.taskflow.user.preferences.application.port.output.PreferenceRepository
import com.danidev.taskflow.user.preferences.domain.UserPreferences
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
class JdbcPreferences(private val db: JdbcTemplate) : PreferenceRepository {
    private companion object {
        const val COLUMNS = "user_id, time_zone, first_day_of_week, initial_view, theme, in_app_notifications, email_notifications"
        val mapper = RowMapper<UserPreferences> { row, _ ->
            if (row.getObject("user_id") == null) UserPreferences()
            else UserPreferences(
                timeZone = row.getString("time_zone"),
                firstDayOfWeek = row.getInt("first_day_of_week"),
                initialView = row.getString("initial_view"),
                theme = row.getString("theme"),
                inAppNotifications = row.getBoolean("in_app_notifications"),
                emailNotifications = row.getBoolean("email_notifications"),
            )
        }
    }

    override fun find(user: UUID) = db.query(
        """SELECT $COLUMNS FROM users u LEFT JOIN user_preferences p ON p.user_id=u.id
           WHERE u.id=? AND u.status='ACTIVE'""",
        mapper, user,
    ).singleOrNull()

    override fun save(user: UUID, values: UserPreferences) = db.query(
        """INSERT INTO user_preferences ($COLUMNS)
           SELECT id, ?, ?, ?, ?, ?, ? FROM users WHERE id=? AND status='ACTIVE'
           ON CONFLICT (user_id) DO UPDATE SET
               time_zone=excluded.time_zone, first_day_of_week=excluded.first_day_of_week,
               initial_view=excluded.initial_view, theme=excluded.theme,
               in_app_notifications=excluded.in_app_notifications, email_notifications=excluded.email_notifications
           RETURNING $COLUMNS""",
        mapper, values.timeZone, values.firstDayOfWeek, values.initialView, values.theme,
        values.inAppNotifications, values.emailNotifications, user,
    ).singleOrNull()

    override fun updateTheme(user: UUID, theme: String) = db.query(
        """INSERT INTO user_preferences (user_id, theme)
           SELECT id, ? FROM users WHERE id=? AND status='ACTIVE'
           ON CONFLICT (user_id) DO UPDATE SET theme=excluded.theme
           RETURNING $COLUMNS""",
        mapper, theme, user,
    ).singleOrNull()
}
