package com.vertivet.clinic;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class ClinicSessions {
  private static final Duration LIFETIME = Duration.ofHours(8);
  private final JdbcTemplate db;
  private final BCryptPasswordEncoder encoder;
  private final String dummyHash;

  ClinicSessions(JdbcTemplate db, BCryptPasswordEncoder encoder) {
    this.db = db;
    this.encoder = encoder;
    this.dummyHash = encoder.encode(UUID.randomUUID().toString());
  }

  public Optional<String> signIn(String clinic, String email, String password) {
    if (clinic == null || email == null || password == null
        || clinic.length() > 80 || email.length() > 254 || password.length() > 256) {
      return Optional.empty();
    }
    var credentials = db.query("""
        SELECT u.id, u.password_hash, m.clinic_id
        FROM users u
        JOIN memberships m ON m.user_id = u.id
        JOIN clinics c ON c.id = m.clinic_id
        WHERE c.slug = ? AND LOWER(u.email) = ?
        """, (row, index) -> new Credentials(row.getString("id"), row.getString("clinic_id"),
        row.getString("password_hash")), clinic.trim().toLowerCase(Locale.ROOT),
        email.trim().toLowerCase(Locale.ROOT)).stream().findFirst();
    if (!encoder.matches(password, credentials.map(Credentials::passwordHash).orElse(dummyHash))
        || credentials.isEmpty()) {
      return Optional.empty();
    }
    var member = credentials.get();
    String token = UUID.randomUUID().toString().replace("-", "");
    db.update("INSERT INTO sessions(token, user_id, clinic_id, expires_at) VALUES (?, ?, ?, ?)",
        token, member.userId(), member.clinicId(), Timestamp.from(Instant.now().plus(LIFETIME)));
    return Optional.of(token);
  }

  public Optional<Member> member(String token) {
    if (token == null || token.length() != 32) return Optional.empty();
    return db.query("""
        SELECT s.user_id, s.clinic_id, u.name, c.name AS clinic, s.expires_at
        FROM sessions s
        JOIN memberships m ON m.user_id = s.user_id AND m.clinic_id = s.clinic_id
        JOIN users u ON u.id = s.user_id
        JOIN clinics c ON c.id = s.clinic_id
        WHERE s.token = ?
        """, (row, index) -> {
          Object expiration = row.getObject("expires_at");
          // SQLite rows can contain epoch milliseconds or the ISO text written by older releases.
          Instant expiresAt = switch (expiration) {
            case Number epoch -> Instant.ofEpochMilli(epoch.longValue());
            case String iso -> Instant.parse(iso);
            default -> row.getTimestamp("expires_at").toInstant();
          };
          return new Session(new Member(row.getString("user_id"), row.getString("clinic_id"),
              row.getString("name"), row.getString("clinic")), expiresAt);
        }, token).stream().findFirst()
        .filter(session -> session.expiresAt().isAfter(Instant.now()))
        .map(Session::member);
  }

  public void signOut(String token) {
    if (token != null) db.update("DELETE FROM sessions WHERE token = ?", token);
  }

  static String bearerToken(String authorization) {
    return authorization != null && authorization.startsWith("Bearer ")
        ? authorization.substring("Bearer ".length()) : null;
  }

  public record Member(String userId, String clinicId, String name, String clinic) {}
  private record Session(Member member, Instant expiresAt) {}
  private record Credentials(String userId, String clinicId, String passwordHash) {}
}
