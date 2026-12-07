
export class HttpError extends Error {
  constructor(message, {
    status = null,
    apiCode = null,
    kind = "http",
  } = {}) {
    super(message);

    this.name = "HttpError";
    this.status = status;
    this.apiCode = apiCode;
    this.kind = kind;
  }
}

// ==================================================
// JSON HTTP REQUESTS
// ==================================================

export async function requestJson(
  url,
  {
    method = "GET",
    headers = {},
    body,
    timeoutMs = 30_000,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new Error(
      "Invalid HTTP request timeout."
    );
  }

  const signal =
    AbortSignal.timeout(timeoutMs);

  let response;
  let data;

  try {
    response = await fetchImpl(
      url,
      {
        method,
        headers: {
          Accept: "application/json",
          ...headers,
        },
        body,
        signal,

        // Prevent unexpected forwarding of
        // authentication credentials.

        redirect: "error",
      }
    );

    // Keep the timeout active while reading
    // the response body.

    data = await response.json();

  } catch {
    if (signal.aborted) {
      throw new HttpError(
        "HTTP request timed out.",
        {
          kind: "timeout",
        }
      );
    }

    throw new HttpError(
      "HTTP request failed or returned invalid JSON.",
      {
        status: response?.status ?? null,

        kind: response
          ? "invalid_response"
          : "network",
      }
    );
  }

  if (
    !response.ok ||
    data?.error
  ) {
    const apiCode =
      Number.isInteger(data?.error?.code)
        ? data.error.code
        : null;

    throw new HttpError(
      `API request failed (HTTP ${response.status}` +
      `${apiCode === null ? "" : `, API code ${apiCode}`}).`,
      {
        status: response.status,
        apiCode,
      }
    );
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw new HttpError(
      "API returned an invalid JSON object.",
      {
        status: response.status,
        kind: "invalid_response",
      }
    );
  }

  return data;
}

// ==================================================
// FORM-ENCODED REQUEST BODY
// ==================================================

export function createFormBody(values) {
  const body = new URLSearchParams();

  for (
    const [key, value]
    of Object.entries(values)
  ) {
    if (
      value === undefined ||
      value === null
    ) {
      continue;
    }

    body.set(key, String(value));
  }

  return body;
}

// ==================================================
// DELAY UTILITY
// ==================================================

export function sleep(milliseconds) {
  if (
    !Number.isSafeInteger(milliseconds) ||
    milliseconds < 0
  ) {
    throw new Error(
      "Invalid delay duration."
    );
  }

  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
