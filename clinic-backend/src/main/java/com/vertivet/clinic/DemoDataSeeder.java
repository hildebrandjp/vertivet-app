package com.vertivet.clinic;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class DemoDataSeeder implements ApplicationRunner {
  private static final List<DemoClinic> CLINICS = List.of(
      new DemoClinic("demo-central", "Demo Central Veterinary Clinic"),
      new DemoClinic("demo-north", "Demo North Veterinary Clinic"));
  private static final List<DemoUser> USERS = List.of(
      new DemoUser("u_demo", "alex.rivers@example.com", "Alex Rivers", "owner"),
      new DemoUser("vet_demo", "sarah.jenkins@example.com", "Sarah Jenkins", "veterinarian"),
      new DemoUser("staff_demo", "jamie.chen@example.com", "Jamie Chen", "staff"),
      new DemoUser("admin_demo", "morgan.lee@example.com", "Morgan Lee", "administrator"));

  private final JdbcTemplate db;
  private final BCryptPasswordEncoder encoder;
  private final String password;

  DemoDataSeeder(JdbcTemplate db, BCryptPasswordEncoder encoder,
                 @Value("${clinic.demo-password}") String password) {
    this.db = db;
    this.encoder = encoder;
    this.password = password;
  }

  @Override
  @Transactional
  public void run(ApplicationArguments arguments) {
    CLINICS.forEach(this::seedClinic);
    for (var user : USERS) {
      seedUser(user);
      for (var clinic : CLINICS) {
        seedMembership(clinic, user);
      }
    }
  }

  private void seedClinic(DemoClinic clinic) {
    db.update("""
        INSERT INTO clinics (id, slug, name)
        SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM clinics WHERE id = ?)
        """, clinic.id(), clinic.id(), clinic.name(), clinic.id());
  }

  private void seedUser(DemoUser user) {
    boolean exists = !db.queryForList("SELECT id FROM users WHERE id = ?", String.class, user.id()).isEmpty();
    if (!exists) {
      db.update("""
          INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)
          """, user.id(), user.email(), user.name(), encoder.encode(password), user.role());
    }
  }

  private void seedMembership(DemoClinic clinic, DemoUser user) {
    db.update("""
        INSERT INTO memberships (clinic_id, user_id, role)
        SELECT ?, ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM memberships WHERE clinic_id = ? AND user_id = ?
        )
        """, clinic.id(), user.id(), user.role(), clinic.id(), user.id());
  }

  private record DemoClinic(String id, String name) {}
  private record DemoUser(String id, String email, String name, String role) {}
}
