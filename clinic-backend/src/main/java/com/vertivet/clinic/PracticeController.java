package com.vertivet.clinic;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/practice")
public class PracticeController {
  private final ClinicSessions sessions;
  private final JdbcTemplate db;

  PracticeController(ClinicSessions sessions, JdbcTemplate db) {
    this.sessions = sessions;
    this.db = db;
  }

  @GetMapping("/workspace")
  public Map<String, Object> workspace(
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    var member = sessions.member(ClinicSessions.bearerToken(authorization))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    var patients = db.queryForList("""
        SELECT p.id, p.name, p.species, c.name AS owner
        FROM patients p JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
        WHERE p.clinic_id = ?
        """, member.clinicId());
    return Map.of(
        "member", Map.of("name", member.name(), "clinic", member.clinic()),
        "notificationScope", member.clinicId(),
        "patients", Map.of("items", patients, "hasMore", false),
        "appointments", Map.of("items", List.of(), "hasMore", false),
        "upcomingNotifications", List.of());
  }
}
