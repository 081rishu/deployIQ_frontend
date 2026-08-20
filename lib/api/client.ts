export type ApiErrorKind = "network" | "http_4xx" | "http_5xx" | "malformed";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status?: number,
    readonly requestId?: string,
    readonly responseBody?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const base = () => process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");

export async function api<T>(path: string, body: unknown): Promise<T> {
  const url = base();
  if (!url) throw new ApiError("The API URL has not been configured.", "network");
  let response: Response;
  try {
    response = await fetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "DeployIQ could not reach the assessment service. Check the network or CORS configuration and try again.",
      "network",
    );
  }

  const requestId =
    response.headers.get("X-Request-ID") ?? response.headers.get("x-request-id") ?? undefined;
  const rawBody = await response.text();
  let responseBody: unknown;
  if (rawBody) {
    try {
      responseBody = JSON.parse(rawBody) as unknown;
    } catch {
      responseBody = rawBody;
    }
  }
  if (!response.ok) {
    if (response.status >= 400 && response.status < 500) {
      throw new ApiError(
        "Some assessment information could not be accepted. Please review and try again.",
        "http_4xx",
        response.status,
        requestId,
        responseBody,
      );
    }
    const suffix = requestId ? ` Reference: ${requestId}.` : "";
    throw new ApiError(
      `The assessment service could not complete this request.${suffix}`,
      "http_5xx",
      response.status,
      requestId,
      responseBody,
    );
  }
  if (!rawBody)
    throw new ApiError(
      "The assessment service returned an unexpected response.",
      "malformed",
      response.status,
      requestId,
    );
  try {
    return JSON.parse(rawBody) as T;
  } catch {
    throw new ApiError(
      "The assessment service returned an unexpected response.",
      "malformed",
      response.status,
      requestId,
      rawBody,
    );
  }
}
