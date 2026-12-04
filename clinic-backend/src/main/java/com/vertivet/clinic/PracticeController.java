package com.vertivet.clinic;

import java.util.List;
import com.vertivet.clinic.PracticeService.Appointment;
import com.vertivet.clinic.PracticeService.Page;
import com.vertivet.clinic.PracticeService.Patient;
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
  public WorkspaceResponse workspace(
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
    var member = sessions.member(ClinicSessions.bearerToken(authorization))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    return new WorkspaceResponse(
        new MemberResponse(member.name(), member.clinic()),
        member.clinicId(),
        new Page<>(practice.allPatients(member), false),
        new Page<>(List.of(), false),
        List.of());
  }

  public record MemberResponse(String name, String clinic) {}

  public record WorkspaceResponse(MemberResponse member, String notificationScope,
                                  Page<Patient> patients, Page<Appointment> appointments,
                                  List<Appointment> upcomingNotifications) {}
}
