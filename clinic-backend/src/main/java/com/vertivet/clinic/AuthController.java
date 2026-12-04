package com.vertivet.clinic;

import java.time.Instant; import java.time.temporal.ChronoUnit; import java.util.Map; import java.util.UUID;
import org.springframework.http.HttpStatus; import org.springframework.jdbc.core.JdbcTemplate; import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder; import org.springframework.web.bind.annotation.*; import org.springframework.web.server.ResponseStatusException;

@RestController @RequestMapping("/auth")
public class AuthController {
  private final JdbcTemplate db; private final BCryptPasswordEncoder encoder;
  AuthController(JdbcTemplate db, BCryptPasswordEncoder encoder){this.db=db;this.encoder=encoder;}
  @PostMapping("/login") public Map<String,String> login(@RequestBody Login input){
    var rows=db.query("SELECT u.*,m.clinic_id FROM users u JOIN memberships m ON m.user_id=u.id JOIN clinics c ON c.id=m.clinic_id WHERE c.slug=? AND lower(u.email)=lower(?)", (rs,n)->Map.of("id",rs.getString("id"),"email",rs.getString("email"),"name",rs.getString("name"),"hash",rs.getString("password_hash"),"clinic",rs.getString("clinic_id")),input.clinic()==null?"demo-central":input.clinic(),input.email());
    if(rows.isEmpty() || !encoder.matches(input.password(),rows.get(0).get("hash"))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Invalid credentials");
    String token=UUID.randomUUID().toString().replace("-",""); db.update("INSERT INTO sessions(token,user_id,clinic_id,expires_at) VALUES(?,?,?,?)",token,rows.get(0).get("id"),rows.get(0).get("clinic"),Instant.now().plus(8,ChronoUnit.HOURS)); return Map.of("token",token);
  }
  @PostMapping("/logout") public void logout(@RequestHeader(value="Authorization",required=false) String auth){if(auth!=null)db.update("DELETE FROM sessions WHERE token=?",auth.replace("Bearer ",""));}
  public record Login(String email,String password,String clinic){}
}
