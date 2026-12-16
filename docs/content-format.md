# Social Scheduler — Content Format

## Overview

Social Scheduler stores content in JSON arrays under the `posts/`
directory.

Each entry represents a unique piece of content and its explicitly
selected publishing destinations.

Content is discovered recursively, allowing files to be organized
by account, month, campaign, or another useful structure.

## Recommended Organization

```text
posts/
├── garretts-dev-desk/
│   ├── 2026_12.json
│   ├── 2027_01.json
│   └── migrated/
└── edge-studio/
    ├── 2026_12.json
    ├── 2027_01.json
    └── migrated/
```

Folder names are organizational only.

The account specified inside each content entry determines routing.

## Basic Content Entry

```json
[
  {
    "id": "gdd-example-001",
    "account": "garretts_dev_desk",
    "theme": "practical_workflows",
    "series": "thoughtful_technology",
    "scheduled_at": "2027-01-05T09:15:00-05:00",
    "posts": [
      "Example content."
    ],
    "media": [],
    "alt": [],
    "platforms": {
      "threads": {
        "status": "queued"
      },
      "bluesky": {
        "status": "queued"
      },
      "mastodon": {
        "status": "queued",
        "visibility": "public"
      }
    }
  }
]
```

The timestamp is illustrative and must be replaced when preparing
actual scheduled content.

## Field Reference

| Field | Type | Description |
| --- | --- | --- |
| id | String | Globally unique content identifier |
| account | String | Configured publishing account |
| theme | String | Optional content classification |
| series | String | Optional content series |
| scheduled_at | String | ISO 8601 timestamp with timezone |
| posts | Array | Ordered text segments |
| media | Array | Shared media attachments |
| alt | Array | Legacy attachment descriptions |
| platforms | Object | Explicit destinations and publication states |

Content IDs must remain unique across the entire queue, including
different folders and accounts.

The account identifier must resolve through `config/accounts.json`.

## Account Identifiers

The original configuration includes:

- `garretts_dev_desk`
- `edge_studio`

The legacy alias `garrett_dev_desk` resolves to
`garretts_dev_desk`.

Use canonical account identifiers when creating new content.

A configured account must also have valid credentials and an enabled
platform integration before it can publish.

## Scheduling

Use complete ISO 8601 timestamps.

Eastern Standard Time example:

```json
"scheduled_at": "2027-01-05T09:15:00-05:00"
```

Eastern Daylight Time example:

```json
"scheduled_at": "2027-07-05T09:15:00-04:00"
```

UTC is also supported:

```json
"scheduled_at": "2027-01-05T14:15:00Z"
```

Avoid timestamps without timezone offsets.

The default publishing windows are:

| Suggested Schedule | Permitted Window |
| --- | --- |
| 09:15 | 09:17–10:00 |
| 12:00 | 12:07–13:00 |
| 15:00 | 15:02–16:00 |
| 18:00 | 18:07–19:00 |

All windows use America/New_York.

Publishing is best-effort within the permitted windows, not
guaranteed at the exact scheduled timestamp.

## Text Formatting

Line breaks within JSON strings must be escaped using `\n`.

For a blank line between paragraphs, use `\n\n`.

Example:

```json
"posts": [
  "This is the first paragraph.\n\nThis is the second paragraph."
]
```

Do not insert unescaped literal newlines inside JSON strings.

## Platform Selection

### Threads Only

```json
"platforms": {
  "threads": {
    "status": "queued"
  }
}
```

### Bluesky and Mastodon

```json
"platforms": {
  "bluesky": {
    "status": "queued"
  },
  "mastodon": {
    "status": "queued",
    "visibility": "public"
  }
}
```

### Instagram

Instagram requires an explicit `format` (`image`, `carousel`, or `reel`),
zero or one caption, and compatible repository-local media. A single-image
example with independent scheduling and text:

```json
"platforms": {
  "instagram": {
    "status": "queued",
    "format": "image",
    "scheduled_at": "2099-01-05T12:00:00-05:00",
    "posts": ["Example Instagram caption."],
    "media": [
      { "type": "image", "path": "media/instagram/example-image.jpg", "alt": "Example graphic." }
    ]
  }
}
```

Carousels require two to ten compatible JPEG images in attachment order.
Reels require one compatible MP4 video; optional `share_to_feed` applies
only to Reels. Do not add Instagram to text-only entries automatically.
See [Instagram content preparation](instagram-content.md) for the exact
media and caption profile.

Platforms omitted from the object are not publication destinations.

## Platform Overrides

Shared fields can be overridden inside individual platform objects.

Supported overrides include:

- `scheduled_at`
- `posts`
- `media`
- `alt`

### Platform-Specific Text

```json
"posts": [
  "A useful dashboard should help people understand what to do next."
],
"platforms": {
  "threads": {
    "status": "queued"
  },
  "bluesky": {
    "status": "queued"
  },
  "mastodon": {
    "status": "queued",
    "posts": [
      "A useful dashboard should help people understand what to do next.\n\n#PowerBI #DataVisualization"
    ],
    "visibility": "public"
  }
}
```

Threads and Bluesky inherit the shared text.

Mastodon uses its own version.

### Platform-Specific Scheduling

```json
"scheduled_at": "2027-01-05T09:15:00-05:00",
"platforms": {
  "threads": {
    "status": "queued"
  },
  "bluesky": {
    "status": "queued",
    "scheduled_at": "2027-01-05T15:00:00-05:00"
  }
}
```

Each platform is evaluated using its effective scheduled timestamp.

### Removing Shared Media for One Platform

```json
"media": [
  {
    "type": "image",
    "path": "media/garretts_dev_desk/example.png",
    "alt": "Description of the example image."
  }
],
"alt": [],
"platforms": {
  "threads": {
    "status": "queued"
  },
  "bluesky": {
    "status": "queued",
    "media": []
  }
}
```

An explicit empty override replaces the shared value.

When overriding media, provide matching attachment descriptions
rather than relying on inherited legacy alt text.

## Media Attachments

Use repository-relative paths.

Recommended format:

```json
"media": [
  {
    "type": "image",
    "path": "media/garretts_dev_desk/power_bi/example.png",
    "alt": "A Power BI dashboard displaying customer support metrics."
  }
],
"alt": []
```

Multiple images:

```json
"media": [
  {
    "type": "image",
    "path": "media/garretts_dev_desk/carousel/slide-01.png",
    "alt": "Opening slide introducing the topic."
  },
  {
    "type": "image",
    "path": "media/garretts_dev_desk/carousel/slide-02.png",
    "alt": "Second slide explaining the first concept."
  }
],
"alt": []
```

The legacy format is also supported:

```json
"media": [
  "media/garretts_dev_desk/example.png"
],
"alt": [
  "Description of the example image."
]
```

Prefer the object-based format for new content.

Threads can also use explicitly supplied public HTTPS media URLs.

Bluesky, Mastodon, and Instagram require local repository media in the
current implementation. Instagram assets are served from commit-pinned
public GitHub URLs.

## Platform Content Constraints

These are implementation defaults. Consult the scheduler configuration
and actual platform requirements for current limits.

| Constraint | Threads | Bluesky | Mastodon | Instagram |
| --- | --- | --- | --- | --- |
| Text limit | 500 JS string units | 300 graphemes | Instance-specific | 2200 JS string units, five hashtags |
| Default Mastodon text fallback | N/A | N/A | 500 | N/A |
| Automatic splitting | No | Yes | Yes | No |
| Attachment limit | 10 | 4 | Instance-specific | 1 image/Reel; 2–10 carousel images |
| Images | Yes | Yes | Yes | JPEG |
| Video | Yes | No | No | H.264 MP4 Reel |

Bluesky also applies a UTF-8 text byte limit.

Mastodon applies server-specific URL counting rules and media limits.
Offline previews use fallback settings.

Threads entries containing media are restricted to one text segment
in the current adapter.

## Multi-Segment Content

```json
"posts": [
  "First part of the discussion.",
  "Second part of the discussion.",
  "Final part of the discussion."
]
```

Behavior differs by platform:

- Threads publishes independent text posts.
- Bluesky publishes a connected root and reply chain.
- Mastodon publishes a connected reply chain.

Bluesky and Mastodon attach shared images to the root segment only.

## Mastodon-Specific Options

```json
"mastodon": {
  "status": "queued",
  "visibility": "public",
  "spoiler_text": "",
  "sensitive": false
}
```

Supported visibility values:

- `public`
- `unlisted`
- `private`
- `direct`

Content visibility is not repository privacy.

A private or direct Mastodon status may still have its source text
exposed if the queue is stored in a public repository.

Do not use this public queue for confidential conversations.

## Publication States

| State | Meaning |
| --- | --- |
| queued | Awaiting eligible publication |
| publishing | Publication is in progress |
| posted | All intended segments confirmed |
| missed | Scheduled publication exceeded its lateness limit |
| error | Publication could not proceed successfully |
| partial | Some segments were confirmed, but not all |
| uncertain | Remote publication outcome requires verification |

New content normally starts with `queued`.

The publishing engine manages subsequent status changes.

Do not add a top-level `status` field to universal content.

## Publication History

Successful platform objects may contain:

- `published_posts`
- `posted_at`
- `posted_account`

Individual publication records contain platform-specific identifiers,
such as Threads post IDs, Bluesky URIs and CIDs, or Mastodon status IDs.

Other runtime fields may include:

- `publishing_started_at`
- `pending_publication`
- `error`
- `error_at`
- `missed_at`
- `missed_reason`
- `partial_at`
- `uncertain_at`

Preserve these fields when editing historical content.

Do not reset a posted, partial, or uncertain publication to queued
without appropriate reconciliation.

## Content Preparation Checklist

1. Pull the latest repository version.
2. Assign a unique content ID.
3. Select the intended account.
4. Set an explicit timezone-aware timestamp.
5. Write the shared content.
6. Add any platform-specific overrides.
7. Add media and useful alt text.
8. Explicitly select publishing destinations.
9. Run a dry run.
10. Review and commit the intended files.

## Validation Commands

Preview all queued content:

```bash
npm run post:dry-run
```

Preview one entry:

```bash
TARGET_POST_ID=gdd-example-001 npm run post:dry-run
```

Audit publication states:

```bash
npm run queue:audit
```

A successful offline preview does not guarantee that a live API
will accept the publication.
