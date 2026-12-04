package com.vertivet.clinic;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
        "clinic.demo-password=integration-test-password",
        "clinic.cors-origin=https://practice.example.test"
    })
class PracticeGraphqlTest {
  @Autowired
  TestRestTemplate http;

  @DynamicPropertySource
  static void database(DynamicPropertyRegistry properties) throws IOException {
    var database = Files.createTempFile("vertivet-graphql-", ".sqlite3").toFile();
    database.deleteOnExit();
    properties.add("spring.datasource.url", () -> "jdbc:sqlite:" + database.getAbsolutePath());
  }

  @Test
  void workspaceReturnsExplicitNullBeforeSignInAndAfterRevocation() {
    String workspace = "{ workspace { member { name clinic } } }";
    assertThat(post(workspace, Map.of(), null).getBody().at("/data/workspace").isNull()).isTrue();

    var signIn = post("""
        mutation ($password: String!) {
          signIn(clinic: "demo-central", email: "alex.rivers@example.com", password: $password)
        }
        """, Map.of("password", "integration-test-password"), null);
    assertThat(signIn.getBody().at("/data/signIn").asBoolean()).isTrue();
    String token = signIn.getHeaders().getFirst(PracticeGraphqlTransport.SESSION_HEADER);
    assertThat(token).matches("[a-f0-9]{32}");
    assertThat(signIn.getBody().toString()).doesNotContain(token);

    var signedIn = post(workspace, Map.of(), token);
    assertThat(signedIn.getBody().at("/data/workspace/member/clinic").asText())
        .isEqualTo("Demo Central Veterinary Clinic");

    var signOut = post("mutation { signOut }", Map.of(), token);
    assertThat(signOut.getHeaders().getFirst(PracticeGraphqlTransport.SESSION_HEADER)).isEqualTo("clear");
    assertThat(post(workspace, Map.of(), token).getBody().at("/data/workspace").isNull()).isTrue();
  }

  @Test
  void graphQlPreflightUsesConfiguredOrigin() {
    var headers = new HttpHeaders();
    headers.setOrigin("https://practice.example.test");
    headers.setAccessControlRequestMethod(HttpMethod.POST);

    var allowed = http.exchange("/graphql", HttpMethod.OPTIONS,
        new HttpEntity<>(headers), String.class);
    assertThat(allowed.getStatusCode().is2xxSuccessful()).isTrue();
    assertThat(allowed.getHeaders().getAccessControlAllowOrigin())
        .isEqualTo("https://practice.example.test");

    headers.setOrigin("https://other.example.test");
    var rejected = http.exchange("/graphql", HttpMethod.OPTIONS,
        new HttpEntity<>(headers), String.class);
    assertThat(rejected.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
  }

  private ResponseEntity<JsonNode> post(String query, Map<String, Object> variables, String token) {
    var headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_JSON);
    if (token != null) headers.setBearerAuth(token);
    var response = http.postForEntity("/graphql",
        new HttpEntity<>(Map.of("query", query, "variables", variables), headers), JsonNode.class);
    assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
    assertThat(response.getBody()).isNotNull();
    assertThat(response.getBody().has("errors")).isFalse();
    return response;
  }
}
