
import {
  expandPosts,
  graphemeCount,
} from "../../scripts/shared/text.mjs";

// ==================================================
// SIMULATED PLATFORM ADAPTER
// ==================================================

export function createSimulatedAdapter({
  failPreparation = false,

  failAtIndex = null,

  invalidResponseAtIndex = null,

  onPublish = null,
} = {}) {
  const calls = {
    prepare: [],
    publish: [],
  };

  const adapter = {
    calls,

    // ----------------------------------------
    // Simulate authentication and preparation
    // ----------------------------------------

    async prepare({
      post,
      assertAllowed,
    }) {
      calls.prepare.push({
        id: post.id,
        platform: post.platform,
        accountId: post.accountId,
      });

      assertAllowed();

      if (failPreparation) {
        throw new Error(
          "Simulated preparation failure."
        );
      }

      let segments;

      if (post.platform === "bluesky") {
        segments = expandPosts(
          post.posts,
          {
            maxLength: 300,
            maxBytes: 3000,
            countLength: graphemeCount,
          }
        );

      } else {
        segments = [...post.posts];
      }

      if (
        !segments.length &&
        post.media.length
      ) {
        segments.push("");
      }

      return segments.map(
        (text, index) => ({
          text,
          index,

          media:
            index === 0
              ? post.media
              : [],
        })
      );
    },

    // ----------------------------------------
    // Simulate one remote publication
    // ----------------------------------------

    async publishSegment({
      post,
      segment,
      index,
      root,
      previous,
    }) {
      calls.publish.push({
        id: post.id,
        platform: post.platform,
        accountId: post.accountId,
        text: segment.text,
        index,
        root,
        previous,
      });

      if (index === failAtIndex) {
        throw new Error(
          "Simulated ambiguous API failure."
        );
      }

      if (
        index === invalidResponseAtIndex
      ) {
        return {};
      }

      if (
        typeof onPublish === "function"
      ) {
        await onPublish({
          post,
          index,
        });
      }

      const reference =
        `${post.id}-${post.platform}-${index}`;

      if (post.platform === "bluesky") {
        return {
          uri: `at://simulated/${reference}`,
          cid: `simulated-cid-${reference}`,
        };
      }

      return {
        id: `simulated-id-${reference}`,
      };
    },
  };

  return adapter;
}
