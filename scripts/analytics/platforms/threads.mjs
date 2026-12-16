
import {
  getAccountPlatform,
} from "../../shared/accounts.mjs";

import {
  requestJson,
} from "../../shared/http.mjs";

import {
  normalizeMetric,
  normalizeMetrics,
  createEmptyObservation,
} from "../metrics.mjs";

// ==================================================
// THREADS ANALYTICS CONFIGURATION
// ==================================================

const API_HOST =
  "https://graph.threads.net";

// The shared export schema includes metrics from other platforms.
// Only request and require fields actually supported by Threads.
export const THREADS_INSIGHT_METRICS = Object.freeze([
  "views", "likes", "replies", "reposts", "quotes", "shares",
]);

const CORE_METRICS = Object.freeze([
  "likes",
  "replies",
  "reposts",
  "quotes",
]);

const POST_FIELDS = [
  "id",
  "text",
  "permalink",
  "media_type",
  "children",
].join(",");

// ==================================================
// ACCOUNT CREDENTIALS
// ==================================================

function requireNumericId(value, label) {
  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value.trim())
  ) {
    throw new Error(
      `Invalid ${label}.`
    );
  }

  return value.trim();
}

export function getThreadsAnalyticsCredentials(
  account,
  config,
  env = process.env
) {
  const accountPlatform =
    getAccountPlatform(
      account,
      "threads",
      config
    );

  const settings =
    accountPlatform.settings;

  const userIdEnv =
    settings.user_id_env;

  const publishingTokenEnv =
    settings.access_token_env;

  if (
    typeof publishingTokenEnv !== "string" ||
    !publishingTokenEnv.endsWith(
      "_ACCESS_TOKEN"
    )
  ) {
    throw new Error(
      "Invalid Threads credential mapping."
    );
  }

  // Derive the dedicated analytics variable
  // from the existing account configuration.

  const analyticsTokenEnv =
    publishingTokenEnv.replace(
      /_ACCESS_TOKEN$/,
      "_ANALYTICS_ACCESS_TOKEN"
    );

  const userId =
    requireNumericId(
      env[userIdEnv],
      "Threads user ID"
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

    userId,

    accessToken:
      accessToken.trim(),
  };
}

// ==================================================
// HTTP REQUEST HELPERS
// ==================================================

export async function requestThreadsAnalytics({
  endpoint,
  params = {},
  credentials,
  config,
  fetchImpl = globalThis.fetch,
}) {
  const apiVersion =
    config.scheduler.platforms
      .threads.api_version ?? "v1.0";

  if (
    !/^v\d+\.\d+$/.test(apiVersion)
  ) {
    throw new Error(
      "Invalid Threads API version."
    );
  }

  // Allow only endpoints needed by this
  // read-only analytics adapter.

  if (
    !/^(?:me|\d+(?:\/insights)?)$/
      .test(endpoint)
  ) {
    throw new Error(
      "Invalid analytics endpoint."
    );
  }

  const url = new URL(
    `${API_HOST}/${apiVersion}/${endpoint}`
  );

  for (
    const [key, value]
    of Object.entries(params)
  ) {
    if (
      value !== null &&
      value !== undefined
    ) {
      url.searchParams.set(
        key,
        String(value)
      );
    }
  }

  return requestJson(
    url.toString(),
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

export function classifyThreadsAnalyticsError(
  error
) {
  const status =
    error?.status;

  const code =
    error?.apiCode;

  if (
    status === 429 ||
    [4, 17, 32, 613].includes(code)
  ) {
    return "rate_limited";
  }

  if (
    status === 401 ||
    [102, 190].includes(code)
  ) {
    return "authentication_failed";
  }

  if (
    status === 403 ||
    [10, 200].includes(code)
  ) {
    return "permission_denied";
  }

  if (status === 404) {
    return "publication_unavailable";
  }

  if (code === 100) {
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

export async function verifyThreadsAnalyticsAccount({
  credentials,
  config,
  fetchImpl = globalThis.fetch,
}) {
  const result =
    await requestThreadsAnalytics({
      endpoint: "me",

      params: {
        fields: "id,username",
      },

      credentials,
      config,
      fetchImpl,
    });

  if (
    typeof result.id !== "string" ||
    result.id !== credentials.userId
  ) {
    throw new Error(
      "Threads analytics account identity mismatch."
    );
  }

  if (
    typeof result.username !== "string" ||
    !result.username.trim()
  ) {
    throw new Error(
      "Threads account identity could not be verified."
    );
  }

  return {
    userId: result.id,

    username:
      result.username,
  };
}

// ==================================================
// NORMALIZE INSIGHTS METRICS
// ==================================================

export function parseThreadsInsights(
  response
) {
  if (!Array.isArray(response?.data)) {
    throw new Error(
      "Invalid Threads Insights response."
    );
  }

  const metrics =
    Object.fromEntries(
      THREADS_INSIGHT_METRICS.map(
        (field) => [field, null]
      )
    );

  const seen = new Set();

  const duplicates = new Set();

  for (const item of response.data) {
    const name = item?.name;

    if (!THREADS_INSIGHT_METRICS.includes(name)) {
      continue;
    }

    // Avoid selecting an arbitrary value
    // when a response has duplicate metrics.

    if (seen.has(name)) {
      duplicates.add(name);
      continue;
    }

    seen.add(name);

    // Media insights should represent
    // lifetime values, not daily series.

    if (item.period !== "lifetime") {
      continue;
    }

    if (
      Array.isArray(item.values) &&
      item.values.length === 1
    ) {
      metrics[name] =
        normalizeMetric(
          item.values[0]?.value
        );
    }
  }

  for (const name of duplicates) {
    metrics[name] = null;
  }

  return normalizeMetrics(metrics);
}

// ==================================================
// NORMALIZE POST METADATA
// ==================================================

function normalizePostUrl(value) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);

    const allowedHosts = [
      "threads.net",
      "www.threads.net",
      "threads.com",
      "www.threads.com",
    ];

    if (
      url.protocol !== "https:" ||
      !allowedHosts.includes(url.hostname) ||
      url.username ||
      url.password
    ) {
      return null;
    }

    // Keep the publication link without
    // unnecessary tracking parameters.

    url.search = "";
    url.hash = "";

    return url.href;

  } catch {
    return null;
  }
}

export function getThreadsMediaCount(
  post
) {
  const type =
    post?.media_type;

  switch (type) {
    case "TEXT":
    case "TEXT_POST":
      return 0;

    case "IMAGE":
    case "VIDEO":
    case "GIF":
      return 1;

    case "CAROUSEL":
    case "CAROUSEL_ALBUM":
      if (
        Array.isArray(post.children?.data) &&
        post.children.data.length > 0 &&
        !post.children.paging?.next
      ) {
        return post.children.data.length;
      }

      return null;

    default:
      return null;
  }
}

export function parseThreadsPost(
  response,
  expectedId
) {
  if (
    !response ||
    typeof response.id !== "string" ||
    response.id !== expectedId
  ) {
    throw new Error(
      "Unexpected Threads publication identity."
    );
  }

  return {
    postText:
      typeof response.text === "string"
        ? response.text
        : null,

    postUrl:
      normalizePostUrl(
        response.permalink
      ),

    mediaCount:
      getThreadsMediaCount(
        response
      ),
  };
}

// ==================================================
// RETRIEVE POST METADATA
// ==================================================

export async function fetchThreadsPost({
  reference,
  credentials,
  config,
  fetchImpl = globalThis.fetch,
}) {
  const id = requireNumericId(
    reference,
    "Threads publication ID"
  );

  const result =
    await requestThreadsAnalytics({
      endpoint: id,

      params: {
        fields: POST_FIELDS,
      },

      credentials,
      config,
      fetchImpl,
    });

  return parseThreadsPost(
    result,
    id
  );
}

// ==================================================
// RETRIEVE LIFETIME POST INSIGHTS
// ==================================================

export async function fetchThreadsInsights({
  reference,
  credentials,
  config,
  fetchImpl = globalThis.fetch,
}) {
  const id = requireNumericId(
    reference,
    "Threads publication ID"
  );

  async function fetchMetrics(fields) {
    const result =
      await requestThreadsAnalytics({
        endpoint:
          `${id}/insights`,

        params: {
          metric:
            fields.join(","),
        },

        credentials,
        config,
        fetchImpl,
      });

    return parseThreadsInsights(
      result
    );
  }

  try {
    return await fetchMetrics(
      THREADS_INSIGHT_METRICS
    );

  } catch (error) {
    const category =
      classifyThreadsAnalyticsError(
        error
      );

    // A metric may not be supported.
    // Attempt the smaller documented set
    // only after an invalid parameter error.

    if (
      category !== "invalid_parameter"
    ) {
      throw error;
    }

    return fetchMetrics(
      CORE_METRICS
    );
  }
}

// ==================================================
// ANALYTICS ADAPTER
// ==================================================

export function createThreadsAnalyticsAdapter({
  env = process.env,

  fetchImpl = globalThis.fetch,
} = {}) {
  // These caches exist only for the current
  // analytics export process.

  const verifiedAccounts =
    new Map();

  const blockedAccounts =
    new Map();

  let rateLimited = false;

  function unavailable(reason) {
    return {
      ...createEmptyObservation(),

      status: "unavailable",

      error: reason,
    };
  }

  function recordFailure(
    accountId,
    error
  ) {
    const category =
      classifyThreadsAnalyticsError(
        error
      );

    if (category === "rate_limited") {
      rateLimited = true;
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

  async function getVerifiedCredentials(
    accountId,
    config
  ) {
    if (
      verifiedAccounts.has(accountId)
    ) {
      return verifiedAccounts.get(
        accountId
      );
    }

    const credentials =
      getThreadsAnalyticsCredentials(
        accountId,
        config,
        env
      );

    await verifyThreadsAnalyticsAccount({
      credentials,
      config,
      fetchImpl,
    });

    verifiedAccounts.set(
      accountId,
      credentials
    );

    return credentials;
  }

  async function collect(
    publication,
    context
  ) {
    const {
      config,
    } = context;

    if (
      publication.platform !== "threads"
    ) {
      throw new Error(
        "Threads analytics adapter received another platform."
      );
    }

    const accountId =
      publication.account;

    if (rateLimited) {
      return unavailable(
        "rate_limited"
      );
    }

    if (
      blockedAccounts.has(accountId)
    ) {
      return unavailable(
        blockedAccounts.get(accountId)
      );
    }

    let credentials;

    try {
      credentials =
        await getVerifiedCredentials(
          accountId,
          config
        );

    } catch (error) {
      const category =
        recordFailure(
          accountId,
          error
        );

      // Credential verification failures
      // should not be repeated for every post.

      const reason =
        category === "request_failed"
          ? "account_verification_failed"
          : category;

      blockedAccounts.set(
        accountId,
        reason
      );

      return unavailable(reason);
    }

    let metadata = {
      postText: null,
      postUrl: null,
      mediaCount: null,
    };

    let metadataCollected = false;

    let metrics =
      normalizeMetrics();

    let insightsCollected = false;

    const errors = [];

    // ----------------------------------------
    // Retrieve publication metadata
    // ----------------------------------------

    try {
      metadata =
        await fetchThreadsPost({
          reference:
            publication.remoteReference,

          credentials,
          config,
          fetchImpl,
        });

      metadataCollected =
        true;

    } catch (error) {
      const category =
        recordFailure(
          accountId,
          error
        );

      errors.push(
        `metadata_${category}`
      );
    }

    // ----------------------------------------
    // Retrieve engagement metrics
    // ----------------------------------------

    if (
      !rateLimited &&
      !blockedAccounts.has(accountId)
    ) {
      try {
        metrics =
          await fetchThreadsInsights({
            reference:
              publication.remoteReference,

            credentials,
            config,
            fetchImpl,
          });

        insightsCollected =
          true;

      } catch (error) {
        const category =
          recordFailure(
            accountId,
            error
          );

        errors.push(
          `insights_${category}`
        );

        // Insights permission failures
        // affect subsequent posts as well.

        if (
          category === "permission_denied"
        ) {
          blockedAccounts.set(
            accountId,
            category
          );
        }
      }
    }

    // ----------------------------------------
    // Determine observation completeness
    // ----------------------------------------

    const availableMetrics =
      THREADS_INSIGHT_METRICS.filter(
        (field) =>
          metrics[field] !== null
      );

    const hasMetadata =
      metadataCollected &&
      Object.values(metadata).some(
        (value) => value !== null
      );

    const completeMetadata =
      metadataCollected &&
      metadata.postUrl !== null &&
      metadata.mediaCount !== null &&
      (
        metadata.postText !== null ||
        metadata.mediaCount > 0
      );

    let status;

    if (
      completeMetadata &&
      insightsCollected &&
      availableMetrics.length ===
        THREADS_INSIGHT_METRICS.length &&
      errors.length === 0
    ) {
      status = "success";

    } else if (
      hasMetadata ||
      availableMetrics.length > 0
    ) {
      status = "partial";

    } else if (
      insightsCollected ||
      errors.some(
        (error) =>
          error.includes("unavailable") ||
          error.includes("permission_denied")
      )
    ) {
      status = "unavailable";

    } else {
      status = "error";
    }

    if (
      insightsCollected &&
      availableMetrics.length <
        THREADS_INSIGHT_METRICS.length
    ) {
      errors.push(
        "missing_metrics"
      );
    }

    if (
      metadataCollected &&
      !completeMetadata
    ) {
      errors.push(
        "missing_metadata"
      );
    }

    return {
      ...metadata,

      metrics,

      status,

      error:
        errors.length
          ? errors.join(";")
          : null,
    };
  }

  return {
    collect,
  };
}
