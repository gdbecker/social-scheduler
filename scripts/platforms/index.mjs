
import {
  SUPPORTED_PLATFORMS,
} from "../shared/config.mjs";

import {
  createBlueskyAdapter,
} from "./bluesky.mjs";

import {
  createThreadsAdapter,
} from "./threads.mjs";

import {
  createMastodonAdapter,
} from "./mastodon.mjs";

import {
  createInstagramAdapter,
} from "./instagram.mjs";

// ==================================================
// ADAPTER CONTRACT VALIDATION
// ==================================================

export function validateAdapter(
  platform,
  adapter
) {
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    throw new Error(
      `Unsupported adapter platform: ${platform}`
    );
  }

  if (
    !adapter ||
    typeof adapter !== "object"
  ) {
    throw new Error(
      `Invalid adapter: ${platform}`
    );
  }

  if (
    typeof adapter.prepare !== "function"
  ) {
    throw new Error(
      `${platform} adapter requires prepare().`
    );
  }

  if (
    typeof adapter.publishSegment !== "function"
  ) {
    throw new Error(
      `${platform} adapter requires publishSegment().`
    );
  }

  return adapter;
}

// ==================================================
// CREATE PLATFORM REGISTRY
// ==================================================

export function createAdapterRegistry(
  adapters = {}
) {
  const registry = new Map();

  for (
    const [platform, adapter]
    of Object.entries(adapters)
  ) {
    registry.set(
      platform,
      validateAdapter(platform, adapter)
    );
  }

  return registry;
}

// ==================================================
// PRODUCTION ADAPTER REGISTRY
// ==================================================

export function createProductionRegistry() {
  return createAdapterRegistry({
    threads:
      createThreadsAdapter(),

    bluesky:
      createBlueskyAdapter(),

    mastodon:
      createMastodonAdapter(),

    instagram:
      createInstagramAdapter(),
  });
}

// ==================================================
// REGISTRY ACCESS
// ==================================================

export function getAdapter(
  registry,
  platform
) {
  if (!registry.has(platform)) {
    throw new Error(
      `No publishing adapter registered for ${platform}.`
    );
  }

  return registry.get(platform);
}

export function listRegisteredPlatforms(
  registry
) {
  return [...registry.keys()];
}
