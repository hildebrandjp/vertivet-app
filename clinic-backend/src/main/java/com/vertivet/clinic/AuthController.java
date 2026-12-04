package com.vertivet.clinic;

import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/auth")
public class AuthController {
  private final ClinicSessions sessions;

  AuthController(ClinicSessions sessions) {
    this.sessions = sessions;
  }

  @PostMapping("/login")
  public Map<String, String> login(@RequestBody Login input) {
    String clinic = input.clinic() == null ? "demo-central" : input.clinic();
    return sessions.signIn(clinic, input.email(), input.password())
        .map(token -> Map.of("token", token))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials"));
  }

  @PostMapping("/logout")
  public void logout(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
    sessions.signOut(ClinicSessions.bearerToken(auth));
  }

  public record Login(String email, String password, String clinic) {}
}
