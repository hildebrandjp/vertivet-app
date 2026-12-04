package com.vertivet.clinic;

import graphql.analysis.MaxQueryComplexityInstrumentation;
import java.util.Optional;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.graphql.server.WebGraphQlInterceptor;
import org.springframework.http.HttpHeaders;

@Configuration(proxyBeanMethods = false)
class PracticeGraphqlTransport {
  static final String SESSION_HEADER = "X-Vertivet-Practice-Session";
  static final String SESSION_CONTEXT = "practiceSession";
  private static final String CLEAR_SESSION = "clear";

  @Bean
  MaxQueryComplexityInstrumentation practiceQueryComplexity() {
    return new MaxQueryComplexityInstrumentation(40);
  }

  @Bean
  WebGraphQlInterceptor practiceSessionInterceptor(ClinicSessions sessions) {
    return (request, chain) -> {
      String token = ClinicSessions.bearerToken(request.getHeaders().getFirst(HttpHeaders.AUTHORIZATION));
      var session = new RequestSession(token, sessions);
      request.configureExecutionInput((input, builder) ->
          builder.graphQLContext(context -> context.put(SESSION_CONTEXT, session)).build());
      return chain.next(request).doOnNext(response -> {
        var headers = response.getResponseHeaders();
        headers.setCacheControl("private, no-store");
        String nextToken = session.responseToken;
        if (nextToken != null) headers.set(SESSION_HEADER, nextToken);
      });
    };
  }

  static final class RequestSession {
    private final String token;
    private final ClinicSessions sessions;
    private Optional<ClinicSessions.Member> member;
    private String responseToken;

    RequestSession(String token, ClinicSessions sessions) {
      this.token = token;
      this.sessions = sessions;
    }

    synchronized Optional<ClinicSessions.Member> member() {
      if (member == null) {
        member = sessions.member(token);
      }
      return member;
    }

    boolean signIn(String clinic, String email, String password) {
      var newToken = sessions.signIn(clinic, email, password);
      newToken.ifPresent(value -> responseToken = value);
      return newToken.isPresent();
    }

    void signOut() {
      sessions.signOut(token);
      responseToken = CLEAR_SESSION;
    }
  }
}
