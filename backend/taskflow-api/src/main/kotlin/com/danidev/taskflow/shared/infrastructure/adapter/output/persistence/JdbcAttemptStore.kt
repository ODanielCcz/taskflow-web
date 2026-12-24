package com.danidev.taskflow.shared.infrastructure.adapter.output.persistence

import com.danidev.taskflow.shared.application.AccessEvent
import com.danidev.taskflow.shared.application.port.output.AttemptStore
import com.danidev.taskflow.shared.application.port.output.ExpiredRecords
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component
import java.util.UUID

@Component
class JdbcAttemptStore(private val db: JdbcTemplate) : AttemptStore, ExpiredRecords {
    override fun attempts(key: String): Int {
        return db.queryForObject("""INSERT INTO auth_limits VALUES (?,1,now()+interval '1 minute')
            ON CONFLICT (bucket) DO UPDATE SET
            attempts=CASE WHEN auth_limits.expires_at<=now() THEN 1 ELSE auth_limits.attempts+1 END,
            expires_at=CASE WHEN auth_limits.expires_at<=now() THEN excluded.expires_at ELSE auth_limits.expires_at END
            RETURNING attempts""", Int::class.java, key) ?: 0
    }

    override fun audit(actor: UUID?, event: AccessEvent) {
        db.update("INSERT INTO security_audit(actor,event) VALUES (?,?)", actor, event.name)
    }

    override fun purgeExpired() {
        db.update("DELETE FROM auth_limits WHERE expires_at <= now()")
        db.update("DELETE FROM security_audit WHERE occurred_at < now() - interval '90 days'")
    }
}
