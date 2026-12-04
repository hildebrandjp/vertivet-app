package com.vertivet.clinic;

import graphql.analysis.MaxQueryComplexityInstrumentation;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.graphql.server.WebGraphQlInterceptor;
import org.springframework.http.HttpHeaders;

@Configuration(proxyBeanMethods = false)
class PracticeGraphqlTransport {
  static final String SESSION_HEADER = "X-Vertivet-Practice-Session";
  static final String SESSION_CONTEXT = "practiceSession";
  static final String NEXT_TOKEN_CONTEXT = "practiceNextToken";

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
        String nextToken = response.getExecutionInput().getGraphQLContext().get(NEXT_TOKEN_CONTEXT);
        if (nextToken != null) headers.set(SESSION_HEADER, nextToken);
      });
    };
  }

  record RequestSession(String token, ClinicSessions sessions) {
    ClinicSessions.Member member() {
      return sessions.member(token).orElse(null);
    }
  }
}
