package com.danidev.taskflow.transport.mail

import jakarta.mail.AuthenticationFailedException
import jakarta.mail.Session
import jakarta.mail.URLName
import org.eclipse.angus.mail.smtp.SMTPTransport

// Angus otherwise connects anonymously when the relay omits AUTH after STARTTLS.
internal class AuthenticatedSmtpTransport(session: Session, url: URLName) : SMTPTransport(session, url) {
    override fun ehlo(domain: String?): Boolean {
        val accepted = super.ehlo(domain)
        if (isSSL && (!accepted || !(supportsExtension("AUTH") || supportsExtension("AUTH=LOGIN")))) {
            throw AuthenticationFailedException("SMTP AUTH required after STARTTLS")
        }
        return accepted
    }
}
