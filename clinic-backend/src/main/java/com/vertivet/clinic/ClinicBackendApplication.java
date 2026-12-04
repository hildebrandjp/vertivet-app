package com.vertivet.clinic;

import java.time.Instant;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

@SpringBootApplication
public class ClinicBackendApplication {
  public static void main(String[] args) { SpringApplication.run(ClinicBackendApplication.class, args); }
  @Bean BCryptPasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }
  @Bean CommandLineRunner seed(JdbcTemplate db, BCryptPasswordEncoder enc, @Value("${clinic.demo-password}") String password) {
    return args -> {
      ensure(db, "clinics", "id", "demo-central", "INSERT INTO clinics(id,slug,name) VALUES(?,?,?)", "demo-central", "demo-central", "Demo Central Veterinary Clinic");
      ensure(db, "clinics", "id", "demo-north", "INSERT INTO clinics(id,slug,name) VALUES(?,?,?)", "demo-north", "demo-north", "Demo North Veterinary Clinic");
      Object[][] users = {{"u_demo","alex.rivers@example.com","Alex Rivers","owner"},{"vet_demo","sarah.jenkins@example.com","Sarah Jenkins","veterinarian"},{"staff_demo","jamie.chen@example.com","Jamie Chen","staff"},{"admin_demo","morgan.lee@example.com","Morgan Lee","administrator"}};
      for (Object[] u : users) {
        ensure(db, "users", "id", (String) u[0], "INSERT INTO users(id,email,name,password_hash,role) VALUES(?,?,?,?,?)", u[0],u[1],u[2],enc.encode(password),u[3]);
        for (String clinic : new String[]{"demo-central","demo-north"}) ensure(db, "memberships", "clinic_id=? AND user_id", clinic+"|"+u[0], "INSERT INTO memberships(clinic_id,user_id,role) VALUES(?,?,?)", clinic,u[0],u[3]);
      }
    };
  }
  static void ensure(JdbcTemplate db,String table,String key,String value,String sql,Object... args){
    int count;
    if (key.contains("AND")) { var p=value.split("\\|",2); count=db.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE clinic_id=? AND user_id=?",Integer.class,p[0],p[1]); }
    else count=db.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE "+key+"=?",Integer.class,value);
    if(count==0) db.update(sql,args);
  }
}
