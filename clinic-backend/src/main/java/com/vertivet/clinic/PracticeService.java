package com.vertivet.clinic;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PracticeService {
  private static final int PAGE_SIZE = 20;
  private static final int NOTIFICATION_LIMIT = 10;
  private static final int LIST_LIMIT = 100;
  private static final String SELECT_CLINIC_PATIENTS = """
      SELECT p.id, p.name, p.species, c.name AS owner
      FROM patients p JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
      WHERE p.clinic_id = ?
      """;
  private static final RowMapper<Patient> PATIENT_ROW = (row, index) ->
      new Patient(row.getString("id"), row.getString("name"),
          row.getString("species"), row.getString("owner"));
  private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
  private static final Pattern TIMESTAMP =
      Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z");
  private static final DateTimeFormatter UTC_MILLIS =
      new DateTimeFormatterBuilder().appendInstant(3).toFormatter();
  private static final String UNAVAILABLE = "The patient is unavailable or already booked at that time.";

  private final JdbcTemplate db;

  PracticeService(JdbcTemplate db) {
    this.db = db;
  }

  public List<Patient> patients(ClinicSessions.Member member) {
    return patients(member.clinicId(), 0, LIST_LIMIT);
  }

  List<Patient> allPatients(ClinicSessions.Member member) {
    return db.query(SELECT_CLINIC_PATIENTS, PATIENT_ROW, member.clinicId());
  }

  public List<Appointment> appointments(ClinicSessions.Member member) {
    return appointments(member.clinicId(), 0, LIST_LIMIT, Instant.now());
  }

  public Workspace workspace(ClinicSessions.Member member, int patientOffset, int appointmentOffset) {
    if (patientOffset < 0 || appointmentOffset < 0) {
      throw new PracticeException("Choose a valid results page.");
    }
    Instant now = Instant.now();
    String clinic = member.clinicId();
    var patients = patients(clinic, patientOffset, PAGE_SIZE + 1);
    var appointments = appointments(clinic, appointmentOffset, PAGE_SIZE + 1, now);
    var notifications = appointmentOffset == 0
        ? first(appointments, NOTIFICATION_LIMIT)
        : appointments(clinic, 0, NOTIFICATION_LIMIT, now);
    return new Workspace(member, notificationScope(member), notifications,
        new Page<>(first(patients, PAGE_SIZE), patients.size() > PAGE_SIZE),
        new Page<>(first(appointments, PAGE_SIZE), appointments.size() > PAGE_SIZE));
  }

  @Transactional
  public Patient register(ClinicSessions.Member member, String name, String species,
                          String owner, String email) {
    name = required(name, 100, "patient name");
    owner = required(owner, 100, "owner name");
    email = required(email, 254, "owner email").toLowerCase(Locale.ROOT);
    if (!EMAIL.matcher(email).matches()) throw new PracticeException("Enter a valid owner email.");
    String patientId = UUID.randomUUID().toString();
    String clientId = UUID.randomUUID().toString();
    db.update("INSERT INTO clients (id, clinic_id, name, email) VALUES (?, ?, ?, ?)",
        clientId, member.clinicId(), owner, email);
    db.update("INSERT INTO patients (id, clinic_id, client_id, name, species) VALUES (?, ?, ?, ?, ?)",
        patientId, member.clinicId(), clientId, name, species);
    return new Patient(patientId, name, species, owner);
  }

  @Transactional
  public Appointment book(ClinicSessions.Member member, String patientId, String startsAt, String reason) {
    validateStart(startsAt);
    patientId = required(patientId, 80, "patient");
    reason = required(reason, 160, "visit reason");
    String id = UUID.randomUUID().toString();
    try {
      int inserted = db.update("""
          INSERT INTO appointments (id, clinic_id, patient_id, starts_at, reason)
          SELECT ?, p.clinic_id, p.id, ?, ? FROM patients p
          WHERE p.clinic_id = ? AND p.id = ? AND NOT EXISTS (
            SELECT 1 FROM appointments a
            WHERE a.clinic_id = p.clinic_id AND a.patient_id = p.id AND a.starts_at = ?
          )
          """, id, startsAt, reason, member.clinicId(), patientId, startsAt);
      if (inserted == 0) throw new PracticeException(UNAVAILABLE);
    } catch (DuplicateKeyException exception) {
      throw new PracticeException(UNAVAILABLE);
    }
    String patient = db.queryForObject("SELECT name FROM patients WHERE clinic_id = ? AND id = ?",
        String.class, member.clinicId(), patientId);
    return new Appointment(id, patient, startsAt, reason);
  }

  private List<Patient> patients(String clinic, int offset, int limit) {
    return db.query(SELECT_CLINIC_PATIENTS + "ORDER BY p.name, p.id LIMIT ? OFFSET ?",
        PATIENT_ROW, clinic, limit, offset);
  }

  private List<Appointment> appointments(String clinic, int offset, int limit, Instant now) {
    return db.query("""
        SELECT a.id, p.name AS patient, a.starts_at, a.reason
        FROM appointments a JOIN patients p ON p.id = a.patient_id AND p.clinic_id = a.clinic_id
        WHERE a.clinic_id = ? AND a.starts_at >= ?
        ORDER BY a.starts_at, a.id LIMIT ? OFFSET ?
        """, (row, index) -> new Appointment(row.getString("id"), row.getString("patient"),
        row.getString("starts_at"), row.getString("reason")), clinic, UTC_MILLIS.format(now), limit, offset);
  }

  private static void validateStart(String startsAt) {
    if (TIMESTAMP.matcher(startsAt).matches()) {
      try {
        Instant instant = Instant.parse(startsAt);
        if (startsAt.equals(UTC_MILLIS.format(instant)) && instant.isAfter(Instant.now())) return;
      } catch (DateTimeParseException ignored) {
        // Invalid calendar date.
      }
    }
    throw new PracticeException("Choose a valid future appointment time.");
  }

  private static String required(String value, int maxLength, String label) {
    String clean = value.strip();
    if (clean.isEmpty() || clean.length() > maxLength) {
      throw new PracticeException("Enter a valid " + label + ".");
    }
    return clean;
  }

  private static <T> List<T> first(List<T> items, int limit) {
    return items.subList(0, Math.min(items.size(), limit));
  }

  private static String notificationScope(ClinicSessions.Member member) {
    try {
      byte[] scope = (member.clinicId() + "\0" + member.userId()).getBytes(StandardCharsets.UTF_8);
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(scope));
    } catch (NoSuchAlgorithmException exception) {
      throw new IllegalStateException(exception);
    }
  }

  public record Patient(String id, String name, String species, String owner) {}
  public record Appointment(String id, String patient, String startsAt, String reason) {}
  public record Page<T>(List<T> items, boolean hasMore) {}
  public record Workspace(ClinicSessions.Member member, String notificationScope,
                          List<Appointment> upcomingNotifications, Page<Patient> patients,
                          Page<Appointment> appointments) {}

  static final class PracticeException extends RuntimeException {
    PracticeException(String message) {
      super(message);
    }
  }
}
