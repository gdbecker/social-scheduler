
import {
  getAccountPlatform,
} from "../../shared/accounts.mjs";

import {
  requestJson,
} from "../../shared/http.mjs";

import {
  normalizeMetrics,
  createEmptyObservation,
} from "../metrics.mjs";

// ==================================================
// INSTANCE CONFIGURATION
// ==================================================

export function normalizeMastodonAnalyticsInstance(
  value
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      "Missing Mastodon instance URL."
    );
  }

  const url = new URL(value.trim());

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Mastodon instance must be an HTTPS origin."
    );
  }

  return url.origin;
}

// ==================================================
// CREDENTIAL RESOLUTION
// ==================================================

export function getMastodonAnalyticsCredentials(
  account,
  config,
  env = process.env
) {
  const accountPlatform =
    getAccountPlatform(
      account,
      "mastodon",
      config
    );

  const settings =
    accountPlatform.settings;

  const publishingTokenEnv =
    settings.access_token_env;

  if (
    typeof publishingTokenEnv !== "string" ||
    !publishingTokenEnv.endsWith(
      "_ACCESS_TOKEN"
    )
  ) {
    throw new Error(
      "Invalid Mastodon credential mapping."
    );
  }

  const analyticsTokenEnv =
    publishingTokenEnv.replace(
      /_ACCESS_TOKEN$/,
      "_ANALYTICS_ACCESS_TOKEN"
    );

  const instanceUrl =
    normalizeMastodonAnalyticsInstance(
      env[settings.instance_url_env]
    );

  const accessToken =
    env[analyticsTokenEnv];

  if (
    typeof accessToken !== "string" ||
    !accessToken.trim()
  ) {
    throw new Error(
      `Missing analytics credential: ${analyticsTokenEnv}`
    );
  }

  return {
    accountId:
      accountPlatform.accountId,

    instanceUrl,

    accessToken:
      accessToken.trim(),
  };
}

// ==================================================
// VALIDATE REMOTE IDENTIFIERS
// ==================================================

function requireMastodonId(
  value,
  label
) {
  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value)
  ) {
    throw new Error(
      `Invalid ${label}.`
    );
  }

  return value;
}

// ==================================================
// HTTP REQUESTS
// ==================================================

export async function requestMastodonAnalytics({
  endpoint,

  credentials,

  config,

  fetchImpl = globalThis.fetch,
}) {
  // Restrict the adapter to the read-only
  // endpoints needed for analytics.

  if (
    !/^\/api\/v1\/(?:accounts\/verify_credentials|statuses\/\d+(?:\/source)?)$/
      .test(endpoint)
  ) {
    throw new Error(
      "Invalid Mastodon analytics endpoint."
    );
  }

  const origin =
    normalizeMastodonAnalyticsInstance(
      credentials.instanceUrl
    );

  return requestJson(
    origin + endpoint,
    {
      method: "GET",

      headers: {
        Authorization:
          `Bearer ${credentials.accessToken}`,
      },

      timeoutMs:
        config.scheduler.scheduler
          .request_timeout_ms,

      fetchImpl,
    }
  );
}

// ==================================================
// ERROR CLASSIFICATION
// ==================================================

export function classifyMastodonAnalyticsError(
  error
) {
  const status = error?.status;

  if (status === 429) {
    return "rate_limited";
  }

  if (status === 401) {
    return "authentication_failed";
  }

  if (status === 403) {
    return "permission_denied";
  }

  if (status === 404) {
    return "publication_unavailable";
  }

  if (
    status === 400 ||
    status === 422
  ) {
    return "invalid_parameter";
  }

  if (error?.kind === "timeout") {
    return "request_timeout";
  }

  if (
    typeof status === "number" &&
    status >= 500
  ) {
    return "server_error";
  }

  return "request_failed";
}

// ==================================================
// VERIFY AUTHENTICATED ACCOUNT
// ==================================================

export async function verifyMastodonAnalyticsAccount({
  credentials,

  config,

  fetchImpl = globalThis.fetch,
}) {
  const response =
    await requestMastodonAnalytics({
      endpoint:
        "/api/v1/accounts/verify_credentials",

      credentials,

      config,

      fetchImpl,
    });

  const id =
    requireMastodonId(
      response.id,

      "Mastodon account ID"
    );

  if (
    typeof response.username !== "string" ||
    !response.username.trim()
  ) {
    throw new Error(
      "Mastodon account identity could not be verified."
    );
  }

  return {
    id,

    username:
      response.username,
  };
}

// ==================================================
// PUBLICATION URL NORMALIZATION
// ==================================================

function normalizeMastodonPostUrl(
  value,
  instanceUrl
) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.origin !== instanceUrl ||
      url.username ||
      url.password
    ) {
      return null;
    }

    url.search = "";
    url.hash = "";

    return url.href;

  } catch {
    return null;
  }
}

// ==================================================
// STATUS NORMALIZATION
// ==================================================

export function parseMastodonStatus(
  status,

  {
    expectedId,
    expectedAccountId,
    instanceUrl,
  }
) {
  if (
    status?.id !== expectedId ||
    status.account?.id !== expectedAccountId
  ) {
    throw new Error(
      "Mastodon publication identity mismatch."
    );
  }

  // This scheduler publishes original
  // statuses, not boost wrapper objects.

  if (status.reblog) {
    throw new Error(
      "Unexpected Mastodon boost record."
    );
  }

  return {
    metrics:
      normalizeMetrics({
        likes:
          status.favourites_count,

        replies:
          status.replies_count,

        reposts:
          status.reblogs_count,

        quotes:
          status.quotes_count,

        views: null,

        shares: null,
      }),

    postUrl:
      normalizeMastodonPostUrl(
        status.url,

        instanceUrl
      ),

    mediaCount:
      Array.isArray(
        status.media_attachments
      )
        ? status.media_attachments.length
        : null,
  };
}

// ==================================================
// RETRIEVE ORIGINAL SOURCE TEXT
// ==================================================

export async function fetchMastodonSource({
  reference,

  credentials,

  config,

  fetchImpl = globalThis.fetch,
}) {
  const id =
    requireMastodonId(
      reference,

      "Mastodon publication ID"
    );

  const response =
    await requestMastodonAnalytics({
      endpoint:
        `/api/v1/statuses/${id}/source`,

      credentials,

      config,

      fetchImpl,
    });

  if (
    response.id !== id ||
    typeof response.text !== "string"
  ) {
    throw new Error(
      "Invalid Mastodon status source."
    );
  }

  return response.text;
}

// ==================================================
// MASTODON ANALYTICS ADAPTER
// ==================================================

export function createMastodonAnalyticsAdapter({
  env = process.env,

  fetchImpl = globalThis.fetch,
} = {}) {
  const verifiedAccounts =
    new Map();

  const blockedAccounts =
    new Map();

  const rateLimitedInstances =
    new Set();

  const unavailableSourceAccounts =
    new Set();

  function emptyObservation(
    status,
    error
  ) {
    return {
      ...createEmptyObservation(),

      status,

      error,
    };
  }

  function recordFailure(
    accountId,
    instanceUrl,
    error
  ) {
    const category =
      classifyMastodonAnalyticsError(
        error
      );

    if (category === "rate_limited") {
      rateLimitedInstances.add(
        instanceUrl
      );
    }

    if (
      category === "authentication_failed"
    ) {
      blockedAccounts.set(
        accountId,
        category
      );
    }

    return category;
  }

  async function collect(
    publication,

    context
  ) {
    if (
      publication.platform !==
        "mastodon"
    ) {
      throw new Error(
        "Mastodon analytics adapter received another platform."
      );
    }

    const config = context.config;

    const accountId =
      publication.account;

    if (
      blockedAccounts.has(accountId)
    ) {
      return emptyObservation(
        "unavailable",

        blockedAccounts.get(accountId)
      );
    }

    // ----------------------------------------
    // Resolve dedicated analytics credentials
    // ----------------------------------------

    let credentials;

    try {
      credentials =
        getMastodonAnalyticsCredentials(
          accountId,
          config,
          env
        );

    } catch {
      blockedAccounts.set(
        accountId,

        "account_verification_failed"
      );

      return emptyObservation(
        "unavailable",

        "account_verification_failed"
      );
    }

    const instanceUrl =
      credentials.instanceUrl;

    if (
      rateLimitedInstances.has(
        instanceUrl
      )
    ) {
      return emptyObservation(
        "unavailable",

        "rate_limited"
      );
    }

    // ----------------------------------------
    // Verify account identity
    // ----------------------------------------

    let identity =
      verifiedAccounts.get(
        accountId
      );

    if (!identity) {
      try {
        identity =
          await verifyMastodonAnalyticsAccount({
            credentials,
            config,
            fetchImpl,
          });

        verifiedAccounts.set(
          accountId,
          identity
        );

      } catch (error) {
        const category =
          recordFailure(
            accountId,
            instanceUrl,
            error
          );

        const reason =
          category === "request_failed"
            ? "account_verification_failed"
            : category;

        blockedAccounts.set(
          accountId,
          reason
        );

        return emptyObservation(
          "unavailable",
          reason
        );
      }
    }

    // ----------------------------------------
    // Retrieve the published status
    // ----------------------------------------

    let reference;
    let status;

    try {
      reference =
        requireMastodonId(
          publication.remoteReference,

          "Mastodon publication ID"
        );

      status =
        await requestMastodonAnalytics({
          endpoint:
            `/api/v1/statuses/${reference}`,

          credentials,
          config,
          fetchImpl,
        });

    } catch (error) {
      const category =
        recordFailure(
          accountId,
          instanceUrl,
          error
        );

      if (
        category === "permission_denied"
      ) {
        blockedAccounts.set(
          accountId,
          category
        );
      }

      return emptyObservation(
        [
          "rate_limited",
          "authentication_failed",
          "permission_denied",
          "publication_unavailable",
        ].includes(category)
          ? "unavailable"
          : "error",

        category
      );
    }

    // ----------------------------------------
    // Confirm ownership before using metrics
    // ----------------------------------------

    let metadata;

    try {
      metadata =
        parseMastodonStatus(
          status,
          {
            expectedId:
              reference,

            expectedAccountId:
              identity.id,

            instanceUrl,
          }
        );

    } catch {
      return emptyObservation(
        "unavailable",

        "publication_identity_mismatch"
      );
    }

    // ----------------------------------------
    // Retrieve original plain-text content
    // ----------------------------------------

    let postText = null;

    const errors = [];

    if (
      !unavailableSourceAccounts.has(
        accountId
      )
    ) {
      try {
        postText =
          await fetchMastodonSource({
            reference,

            credentials,

            config,

            fetchImpl,
          });

      } catch (error) {
        const category =
          recordFailure(
            accountId,
            instanceUrl,
            error
          );

        errors.push(
          `source_${category}`
        );

        // Avoid repeatedly requesting an
        // endpoint the account cannot access.

        if (
          category ===
            "permission_denied"
        ) {
          unavailableSourceAccounts.add(
            accountId
          );
        }
      }

    } else {
      errors.push(
        "source_permission_denied"
      );
    }

    // ----------------------------------------
    // Evaluate observation completeness
    // ----------------------------------------

    const coreMetrics = [
      "likes",
      "replies",
      "reposts",
    ];

    if (
      !coreMetrics.every(
        (field) =>
          metadata.metrics[field] !== null
      )
    ) {
      errors.push(
        "missing_metrics"
      );
    }

    if (
      postText === null ||
      metadata.postUrl === null ||
      metadata.mediaCount === null
    ) {
      errors.push(
        "missing_metadata"
      );
    }

    // Quotes are optional because support
    // varies between Mastodon versions.
    // Views and shares are not required.

    return {
      ...metadata,

      postText,

      status:
        errors.length === 0
          ? "success"
          : "partial",

      error:
        errors.length > 0
          ? errors.join(";")
          : null,
    };
  }

  return {
    collect,
  };
}
