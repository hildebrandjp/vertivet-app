import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getApiBaseUrl } from "@/app/shared/server/env";
import { SESSION_SECONDS } from "@/server/practice/application/practice";
import { runPracticeGraphQL } from "@/server/practice/graphql/schema";
import { getPracticeService } from "@/server/practice/infrastructure/runtime";
import { PRACTICE_GRAPHQL } from "@/shared/practice/contracts";

const SESSION_COOKIE_NAME = "vv_practice_session";
const SPRING_SESSION_COOKIE_NAME = "vv_clinic_practice_session";
const SPRING_SESSION_HEADER = "X-Vertivet-Practice-Session";
const SPRING_TOKEN_PATTERN = /^[a-f0-9]{32}$/;
const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_REQUEST_BYTES = 16 * 1024;
const HTTP_STATUS = {
  badRequest: 400,
  forbidden: 403,
  payloadTooLarge: 413,
  unsupportedMediaType: 415,
  badGateway: 502,
} as const;
const INVALID_GRAPHQL_REQUEST = "Invalid GraphQL request.";

function failure(message: string, status: number) {
  return NextResponse.json(
    { errors: [{ message }] },
    { status, headers: NO_STORE },
  );
}

function setSession(
  response: NextResponse,
  name: string,
  token: string | null,
) {
  response.cookies.set(name, token ?? "", {
    path: PRACTICE_GRAPHQL.path,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: token ? SESSION_SECONDS : 0,
  });
}

async function forwardToSpring(
  apiBaseUrl: string,
  request: NextRequest,
  body: object,
) {
  try {
    const token = request.cookies.get(SPRING_SESSION_COOKIE_NAME)?.value;
    const upstream = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": PRACTICE_GRAPHQL.mediaType,
        Accept: PRACTICE_GRAPHQL.mediaType,
        ...(token &&
          SPRING_TOKEN_PATTERN.test(token) && {
            Authorization: `Bearer ${token}`,
          }),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const result = await upstream.json();
    if (
      !result ||
      typeof result !== "object" ||
      !("data" in result || Array.isArray(result.errors))
    ) {
      throw new Error("Unexpected GraphQL response.");
    }
    const response = NextResponse.json(result, {
      status: upstream.status,
      headers: NO_STORE,
    });
    if (upstream.ok) {
      const nextToken = upstream.headers.get(SPRING_SESSION_HEADER);
      if (nextToken === "clear") {
        setSession(response, SPRING_SESSION_COOKIE_NAME, null);
      } else if (nextToken && SPRING_TOKEN_PATTERN.test(nextToken)) {
        setSession(response, SPRING_SESSION_COOKIE_NAME, nextToken);
      }
    }
    return response;
  } catch {
    return failure(
      "The practice service is unavailable.",
      HTTP_STATUS.badGateway,
    );
  }
}

async function readBody(request: NextRequest): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      throw new RangeError("Request too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const allowedOrigin =
    process.env.VERTIVET_ORIGIN ||
    (host ? `${request.nextUrl.protocol}//${host}` : request.nextUrl.origin);
  if (origin && origin !== allowedOrigin)
    return failure("Origin is not allowed.", HTTP_STATUS.forbidden);
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    PRACTICE_GRAPHQL.mediaType
  ) {
    return failure("Send a JSON request.", HTTP_STATUS.unsupportedMediaType);
  }
  let body: unknown;
  try {
    body = await readBody(request);
  } catch (error) {
    return error instanceof RangeError
      ? failure("Request is too large.", HTTP_STATUS.payloadTooLarge)
      : failure("Invalid JSON.", HTTP_STATUS.badRequest);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return failure(INVALID_GRAPHQL_REQUEST, HTTP_STATUS.badRequest);
  const { query, variables, operationName } = body as Record<string, unknown>;
  if (
    typeof query !== "string" ||
    (variables != null &&
      (typeof variables !== "object" || Array.isArray(variables))) ||
    (operationName != null && typeof operationName !== "string")
  ) {
    return failure(INVALID_GRAPHQL_REQUEST, HTTP_STATUS.badRequest);
  }
  const apiBaseUrl = getApiBaseUrl();
  if (apiBaseUrl) {
    return forwardToSpring(apiBaseUrl, request, {
      query,
      variables,
      operationName,
    });
  }
  const { result, nextToken } = await runPracticeGraphQL(
    getPracticeService(),
    {
      query,
      variables: variables as Record<string, unknown> | undefined,
      operationName:
        typeof operationName === "string" ? operationName : undefined,
    },
    request.cookies.get(SESSION_COOKIE_NAME)?.value,
  );
  const response = NextResponse.json(result, {
    headers: NO_STORE,
  });
  if (nextToken !== undefined) {
    setSession(response, SESSION_COOKIE_NAME, nextToken);
  }
  return response;
}
