package com.vertivet.clinic;

import static com.vertivet.clinic.PracticeGraphqlTransport.SESSION_CONTEXT;

import com.vertivet.clinic.PracticeGraphqlTransport.RequestSession;
import com.vertivet.clinic.PracticeService.PracticeException;
import graphql.GraphQLError;
import graphql.GraphqlErrorBuilder;
import graphql.language.Field;
import graphql.schema.DataFetchingEnvironment;
import java.util.List;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.ContextValue;
import org.springframework.graphql.data.method.annotation.GraphQlExceptionHandler;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;

@Controller
class PracticeGraphqlController {
  private final PracticeService practice;
  PracticeGraphqlController(PracticeService practice) {
    this.practice = practice;
  }

  @QueryMapping
  ClinicSessions.Member me(@ContextValue(SESSION_CONTEXT) RequestSession session) {
    return session.member().orElse(null);
  }

  @QueryMapping
  PracticeService.Workspace workspace(@ContextValue(SESSION_CONTEXT) RequestSession session,
                                      @Argument int patientOffset, @Argument int appointmentOffset) {
    return session.member()
        .map(member -> practice.workspace(member, patientOffset, appointmentOffset))
        .orElse(null);
  }

  @QueryMapping
  List<PracticeService.Patient> patients(@ContextValue(SESSION_CONTEXT) RequestSession session) {
    return practice.patients(requireMember(session));
  }

  @QueryMapping
  List<PracticeService.Appointment> appointments(@ContextValue(SESSION_CONTEXT) RequestSession session) {
    return practice.appointments(requireMember(session));
  }

  @MutationMapping
  boolean signIn(@ContextValue(SESSION_CONTEXT) RequestSession session, @Argument String clinic,
                 @Argument String email, @Argument String password, DataFetchingEnvironment environment) {
    requireSingleMutation(environment);
    if (session.member().isPresent()) {
      throw new PracticeException("Sign out before signing in again.");
    }
    if (!session.signIn(clinic, email, password)) {
      throw new PracticeException("Invalid clinic or credentials.");
    }
    return true;
  }

  @MutationMapping
  boolean signOut(@ContextValue(SESSION_CONTEXT) RequestSession session, DataFetchingEnvironment environment) {
    requireSingleMutation(environment);
    session.signOut();
    return true;
  }

  @MutationMapping
  PracticeService.Patient registerPatient(@ContextValue(SESSION_CONTEXT) RequestSession session,
      @Argument String name, @Argument String species, @Argument String owner, @Argument String email,
      DataFetchingEnvironment environment) {
    requireSingleMutation(environment);
    return practice.register(requireMember(session), name, species, owner, email);
  }

  @MutationMapping
  PracticeService.Appointment bookAppointment(@ContextValue(SESSION_CONTEXT) RequestSession session,
      @Argument String patientId, @Argument String startsAt, @Argument String reason,
      DataFetchingEnvironment environment) {
    requireSingleMutation(environment);
    return practice.book(requireMember(session), patientId, startsAt, reason);
  }

  @GraphQlExceptionHandler
  GraphQLError handlePracticeError(PracticeException exception, DataFetchingEnvironment environment) {
    return GraphqlErrorBuilder.newError(environment).message(exception.getMessage()).build();
  }

  private static ClinicSessions.Member requireMember(RequestSession session) {
    return session.member().orElseThrow(() -> new PracticeException("Sign in to access this clinic."));
  }

  private static void requireSingleMutation(DataFetchingEnvironment environment) {
    var selections = environment.getOperationDefinition().getSelectionSet().getSelections();
    if (selections.size() != 1 || !(selections.getFirst() instanceof Field)) {
      throw new PracticeException("Send one mutation field per request.");
    }
  }
}
