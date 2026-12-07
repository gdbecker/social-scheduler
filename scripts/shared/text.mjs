
const graphemeSegmenter = new Intl.Segmenter(
  "en",
  {
    granularity: "grapheme",
  }
);

// ==================================================
// TEXT MEASUREMENT
// ==================================================

export function graphemeCount(text) {
  return [
    ...graphemeSegmenter.segment(text),
  ].length;
}

export function utf8ByteCount(text) {
  return Buffer.byteLength(
    text,
    "utf8"
  );
}

export function codePointCount(text) {
  return Array.from(text).length;
}

// ==================================================
// TEXT LIMITS
// ==================================================

export function textFits(
  text,
  {
    maxLength,
    maxBytes = Infinity,
    countLength = graphemeCount,
  }
) {
  return (
    countLength(text) <= maxLength &&
    utf8ByteCount(text) <= maxBytes
  );
}

function validateLimits({
  maxLength,
  maxBytes = Infinity,
  countLength = graphemeCount,
}) {
  if (
    !Number.isInteger(maxLength) ||
    maxLength <= 0
  ) {
    throw new Error(
      "maxLength must be a positive integer."
    );
  }

  if (
    maxBytes !== Infinity &&
    (
      !Number.isInteger(maxBytes) ||
      maxBytes <= 0
    )
  ) {
    throw new Error(
      "maxBytes must be a positive integer."
    );
  }

  if (typeof countLength !== "function") {
    throw new Error(
      "countLength must be a function."
    );
  }
}

// ==================================================
// URL PROTECTION
// ==================================================

function findUrls(text) {
  return [
    ...text.matchAll(
      /https?:\/\/[^\s]+/gi
    ),
  ].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

// ==================================================
// SAFE SEGMENT BOUNDARIES
// ==================================================

function getSafePrefix(
  text,
  limits,
  protectUrls
) {
  const urls = protectUrls
    ? findUrls(text)
    : [];

  let bestEnd = 0;

  for (const part of graphemeSegmenter.segment(text)) {
    const end =
      part.index + part.segment.length;

    // Never choose a boundary inside a URL.

    const insideUrl = urls.some(
      (url) =>
        end > url.start &&
        end < url.end
    );

    if (insideUrl) {
      continue;
    }

    const candidate = text.slice(0, end);

    if (textFits(candidate, limits)) {
      bestEnd = end;
    } else {
      break;
    }
  }

  return text.slice(0, bestEnd);
}

function chooseNaturalBoundary(
  prefix,
  remaining,
  protectUrls
) {
  const boundaries = new Set(
    Array.from(
      graphemeSegmenter.segment(prefix),
      (part) =>
        part.index + part.segment.length
    )
  );

  const urls = protectUrls
    ? findUrls(remaining)
    : [];

  function validBoundary(index) {
    return (
      index > 0 &&
      boundaries.has(index) &&
      !urls.some(
        (url) =>
          index > url.start &&
          index < url.end
      )
    );
  }

  const minimumPreferredLength = Math.min(
    80,
    Math.floor(prefix.length * 0.4)
  );

  // Prefer paragraph boundaries.

  const paragraphs = [
    ...prefix.matchAll(/\n\s*\n/g),
  ].reverse();

  for (const match of paragraphs) {
    const cut =
      match.index + match[0].length;

    if (
      cut >= minimumPreferredLength &&
      validBoundary(cut)
    ) {
      return cut;
    }
  }

  // Otherwise prefer sentence boundaries.

  const sentences = [
    ...prefix.matchAll(
      /[.!?](?:["'”’)]*)\s+/g
    ),
  ].reverse();

  for (const match of sentences) {
    const cut =
      match.index + match[0].length;

    if (
      cut >= minimumPreferredLength &&
      validBoundary(cut)
    ) {
      return cut;
    }
  }

  // Otherwise prefer whitespace.

  const whitespace = [
    ...prefix.matchAll(/\s+/g),
  ].reverse();

  for (const match of whitespace) {
    const cut =
      match.index + match[0].length;

    if (validBoundary(cut)) {
      return cut;
    }
  }

  return prefix.length;
}

// ==================================================
// TEXT SEGMENTATION
// ==================================================

export function splitLongText(
  text,
  {
    maxLength,
    maxBytes = Infinity,
    countLength = graphemeCount,
    protectUrls = true,
  }
) {
  const limits = {
    maxLength,
    maxBytes,
    countLength,
  };

  validateLimits(limits);

  if (
    typeof text !== "string" ||
    !text.trim()
  ) {
    throw new Error(
      "Text must be a nonempty string."
    );
  }

  if (textFits(text, limits)) {
    return [text];
  }

  const segments = [];
  let remaining = text.trim();

  while (!textFits(remaining, limits)) {
    const prefix = getSafePrefix(
      remaining,
      limits,
      protectUrls
    );

    if (!prefix) {
      throw new Error(
        "Unable to split text safely. A URL or Unicode character may exceed the configured limits."
      );
    }

    const cut = chooseNaturalBoundary(
      prefix,
      remaining,
      protectUrls
    );

    const segment = remaining
      .slice(0, cut)
      .trim();

    if (!segment || !textFits(segment, limits)) {
      throw new Error(
        "Generated text segment is invalid."
      );
    }

    segments.push(segment);

    remaining = remaining
      .slice(cut)
      .trimStart();
  }

  if (remaining) {
    segments.push(remaining);
  }

  return segments;
}

// ==================================================
// EXPAND CONTENT SEGMENTS
// ==================================================

export function expandPosts(
  posts,
  {
    maxLength,
    maxBytes = Infinity,
    countLength = graphemeCount,
    autoSplit = true,
    protectUrls = true,
  }
) {
  if (!Array.isArray(posts)) {
    throw new Error(
      "posts must be an array."
    );
  }

  const limits = {
    maxLength,
    maxBytes,
    countLength,
  };

  validateLimits(limits);

  const expanded = [];

  for (const text of posts) {
    if (
      typeof text !== "string" ||
      !text.trim()
    ) {
      throw new Error(
        "Post segments must contain valid text."
      );
    }

    if (textFits(text, limits)) {
      expanded.push(text);
      continue;
    }

    if (!autoSplit) {
      throw new Error(
        `Post exceeds the configured limit of ${maxLength}.`
      );
    }

    expanded.push(
      ...splitLongText(text, {
        ...limits,
        protectUrls,
      })
    );
  }

  return expanded;
}
