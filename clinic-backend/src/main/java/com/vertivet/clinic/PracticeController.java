package com.vertivet.clinic;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/practice")
public class PracticeController {
  private final ClinicSessions sessions;
  private final PracticeService practice;

  PracticeController(ClinicSessions sessions, PracticeService practice) {
    this.sessions = sessions;
    this.practice = practice;
  }

  @GetMapping("/workspace")
  public Map<String, Object> workspace(
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    var member = sessions.member(ClinicSessions.bearerToken(authorization))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    return Map.of(
        "member", Map.of("name", member.name(), "clinic", member.clinic()),
        "notificationScope", member.clinicId(),
        "patients", Map.of("items", practice.allPatients(member), "hasMore", false),
        "appointments", Map.of("items", List.of(), "hasMore", false),
        "upcomingNotifications", List.of());
  }
}
