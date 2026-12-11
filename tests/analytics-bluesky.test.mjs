
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  parseBlueskyReference,
  createBlueskyPostUrl,
  getBlueskyMediaCount,
  parseBlueskyPost,
  createBlueskyAnalyticsAdapter,
} from "../scripts/analytics/platforms/bluesky.mjs";

import {
  calculateEngagement,
} from "../scripts/analytics/metrics.mjs";

// ==================================================
// FIXTURES
// ==================================================

const config = loadConfig();

const DID =
  "did:plc:example";

const URI =
  `at://${DID}/app.bsky.feed.post/example1`;

const publication = {
  contentId: "bluesky-analytics-test",

  platform: "bluesky",

  account: "garretts_dev_desk",

  remoteReference: URI,

  cid: "example-cid",
};

function createPost(
  overrides = {}
) {
  return {
    uri: URI,

    cid: "example-cid",

    author: {
      did: DID,
      handle: "example.bsky.social",
    },

    record: {
      $type: "app.bsky.feed.post",

      text:
        "Actual published Bluesky text.",
    },

    likeCount: 12,
    replyCount: 3,
    repostCount: 2,
    quoteCount: 1,

    ...overrides,
  };
}

function createFixture({
  status = 200,

  posts = [createPost()],

  failRequest = false,
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options
  ) {
    const url = new URL(input);

    calls.push({
      url,

      method:
        options.method,

      headers:
        new Headers(options.headers),
    });

    if (failRequest) {
      throw new Error(
        "Simulated network failure."
      );
    }

    if (status !== 200) {
      return Response.json(
        {
          error: "SimulatedFailure",
        },

        { status }
      );
    }

    return Response.json({
      posts,
    });
  }

  const adapter =
    createBlueskyAnalyticsAdapter({
      fetchImpl,
    });

  return {
    calls,

    collect(
      post = publication
    ) {
      return adapter.collect(
        post,

        { config }
      );
    },
  };
}

// ==================================================
// REFERENCE TESTS
// ==================================================

test("Bluesky AT references are parsed", () => {
  const result =
    parseBlueskyReference(URI);

  assert.equal(
    result.did,
    DID
  );

  assert.equal(
    result.recordKey,
    "example1"
  );
});

test("Non-post AT references are rejected", () => {
  assert.throws(
    () => parseBlueskyReference(
      `at://${DID}/app.bsky.actor.profile/self`
    )
  );
});

test("Unexpected reference URLs are rejected", () => {
  assert.throws(
    () => parseBlueskyReference(
      "https://example.com/post/1"
    )
  );
});

test("Bluesky permalinks use persistent DIDs", () => {
  assert.equal(
    createBlueskyPostUrl(URI),

    `https://bsky.app/profile/${DID}/post/example1`
  );
});

// ==================================================
// MEDIA TESTS
// ==================================================

test("Text-only Bluesky records have zero attachments", () => {
  assert.equal(
    getBlueskyMediaCount(
      createPost().record
    ),

    0
  );
});

test("Bluesky image embeds are counted", () => {
  assert.equal(
    getBlueskyMediaCount({
      $type: "app.bsky.feed.post",

      embed: {
        $type: "app.bsky.embed.images",

        images: [
          {},
          {},
          {},
        ],
      },
    }),

    3
  );
});

test("External link previews are not uploaded media", () => {
  assert.equal(
    getBlueskyMediaCount({
      $type: "app.bsky.feed.post",

      embed: {
        $type:
          "app.bsky.embed.external",
      },
    }),

    0
  );
});

test("Quoted records with image attachments count the images", () => {
  assert.equal(
    getBlueskyMediaCount({
      $type: "app.bsky.feed.post",

      embed: {
        $type:
          "app.bsky.embed.recordWithMedia",

        media: {
          $type:
            "app.bsky.embed.images",

          images: [{}, {}],
        },
      },
    }),

    2
  );
});

test("Unknown embed types remain unavailable", () => {
  assert.equal(
    getBlueskyMediaCount({
      $type: "app.bsky.feed.post",

      embed: {
        $type: "unknown.embed",
      },
    }),

    null
  );
});

// ==================================================
// RESPONSE NORMALIZATION
// ==================================================

test("Bluesky metrics and actual text are normalized", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [createPost()],
      },

      publication
    );

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.metrics.likes,
    12
  );

  assert.equal(
    result.metrics.replies,
    3
  );

  assert.equal(
    result.metrics.reposts,
    2
  );

  assert.equal(
    result.metrics.quotes,
    1
  );

  assert.equal(
    result.postText,

    "Actual published Bluesky text."
  );
});

test("Unsupported views and shares remain null", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [createPost()],
      },

      publication
    );

  assert.equal(
    result.metrics.views,
    null
  );

  assert.equal(
    result.metrics.shares,
    null
  );

  assert.equal(
    result.status,
    "success"
  );
});

test("Missing metric values are not fabricated", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [
          createPost({
            quoteCount: undefined,
          }),
        ],
      },

      publication
    );

  assert.equal(
    result.metrics.quotes,
    null
  );

  assert.equal(
    result.status,
    "partial"
  );

  assert.match(
    result.error,
    /missing_metrics/
  );
});

test("Confirmed zero engagement remains numeric zero", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [
          createPost({
            likeCount: 0,
            replyCount: 0,
            repostCount: 0,
            quoteCount: 0,
          }),
        ],
      },

      publication
    );

  assert.equal(
    result.metrics.likes,
    0
  );

  assert.equal(
    result.status,
    "success"
  );
});

test("Missing public posts are unavailable", () => {
  const result =
    parseBlueskyPost(
      { posts: [] },

      publication
    );

  assert.equal(
    result.status,
    "unavailable"
  );

  assert.equal(
    result.error,

    "publication_unavailable"
  );
});

test("CID mismatches prevent incorrect attribution", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [
          createPost({
            cid: "different-cid",
          }),
        ],
      },

      publication
    );

  assert.equal(
    result.error,

    "publication_identity_mismatch"
  );
});

test("Author DID mismatches prevent incorrect attribution", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [
          createPost({
            author: {
              did: "did:plc:other",
            },
          }),
        ],
      },

      publication
    );

  assert.equal(
    result.status,
    "unavailable"
  );
});

test("Core interactions remain available without views", () => {
  const result =
    parseBlueskyPost(
      {
        posts: [createPost()],
      },

      publication
    );

  const engagement =
    calculateEngagement(
      result.metrics
    );

  assert.equal(
    engagement.total_interactions,
    17
  );

  assert.equal(
    engagement.engagement_rate_pct,
    null
  );
});

// ==================================================
// HTTP AND FAILURE TESTS
// ==================================================

test("Bluesky analytics uses an unauthenticated GET request", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    fixture.calls.length,
    1
  );

  const call =
    fixture.calls[0];

  assert.equal(
    call.url.origin,

    "https://public.api.bsky.app"
  );

  assert.equal(
    call.url.pathname,

    "/xrpc/app.bsky.feed.getPosts"
  );

  assert.equal(
    call.url.searchParams.get("uris"),

    URI
  );

  assert.equal(
    call.method,
    "GET"
  );

  assert.equal(
    call.headers.has("Authorization"),

    false
  );
});

test("Rate limits stop subsequent Bluesky requests", async () => {
  const fixture =
    createFixture({
      status: 429,
    });

  const first =
    await fixture.collect();

  const second =
    await fixture.collect();

  assert.equal(
    first.error,
    "rate_limited"
  );

  assert.equal(
    second.error,
    "rate_limited"
  );

  assert.equal(
    fixture.calls.length,
    1
  );
});

test("Server failures do not fabricate engagement", async () => {
  const fixture =
    createFixture({
      status: 503,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "error"
  );

  assert.equal(
    result.error,
    "server_error"
  );

  assert.equal(
    result.metrics.likes ?? null,
    null
  );
});

test("Network failures return sanitized error categories", async () => {
  const fixture =
    createFixture({
      failRequest: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.error,
    "request_failed"
  );
});
