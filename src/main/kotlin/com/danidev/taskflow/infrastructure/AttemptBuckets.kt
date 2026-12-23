package com.danidev.taskflow.infrastructure

import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Component

@Component
class AttemptBuckets(private val db: JdbcTemplate) {
    fun attempts(key: String): Int {
        return db.queryForObject("""INSERT INTO auth_limits VALUES (?,1,now()+interval '1 minute')
            ON CONFLICT (bucket) DO UPDATE SET
            attempts=CASE WHEN auth_limits.expires_at<=now() THEN 1 ELSE auth_limits.attempts+1 END,
            expires_at=CASE WHEN auth_limits.expires_at<=now() THEN excluded.expires_at ELSE auth_limits.expires_at END
            RETURNING attempts""", Int::class.java, key) ?: 0
    }
    fun audit(actor: java.util.UUID, event: String) {
        db.update("INSERT INTO security_audit(actor,event) VALUES (?,?)", actor, event)
    }
}
