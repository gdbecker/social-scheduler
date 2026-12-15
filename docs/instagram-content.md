# Instagram Content Preparation

## Overview

Social Scheduler includes an offline Instagram content
preparation and validation component.

The component supports single-image posts, image
carousels, and reels.

Instagram publishing remains disabled until the
publishing adapter and production integration are
implemented.

## Media Formats

Supported publication formats:

- image
- carousel
- reel

A single-image publication requires one JPEG file.

An image carousel requires between two and ten JPEG files.

A reel requires one MP4 video.

Mixed-media carousels and Stories are not supported
by the initial implementation.

## Image Compatibility

The initial image policy requires:

- JPEG encoding.
- Maximum file size of 8 MB.
- Width between 320 and 1440 pixels.
- Aspect ratio between 4:5 and 1.91:1.
- Normalized orientation.
- Matching carousel image aspect ratios.

Recommended portrait image dimensions:

1080 x 1350 pixels.

Recommended square image dimensions:

1080 x 1080 pixels.

Image alt text is supported.

Missing alt text produces a validation warning.

## Reel Compatibility

The initial reel policy requires:

- MP4 container.
- H.264 video encoding.
- yuv420p pixel format.
- Normalized orientation.
- Progressive video.
- Duration between 3 and 900 seconds.
- Frame rate between 23 and 60 fps.
- Maximum video width of 1920 pixels.
- AAC audio when present.
- Audio sample rate no greater than 48 kHz.
- Repository file size no greater than 40 MiB.

Recommended dimensions:

1080 x 1920 pixels.

The media preparation utility produces 30 fps video.

These constraints represent the initial Social
Scheduler compatibility profile rather than every
format supported by Instagram.

## Content Contract

Instagram publication state is defined under:

platforms.instagram

Supported state fields:

- status
- format
- posts
- media
- alt
- scheduled_at
- share_to_feed

The Instagram format must be explicitly specified.

Instagram supports zero or one caption per publication.

Captions are not automatically split into multiple posts.

The initial caption policy allows up to 2200 UTF-16
code units and five hashtags.

The share_to_feed option applies to reels only.

Its default value is true.

Platform-specific captions, schedules, and media override
the corresponding shared content properties.

If Instagram overrides shared media, it does not inherit
unrelated shared legacy alt text.

## Carousel Behavior

Carousel publication order follows the order of media
items in the JSON array.

Duplicate media paths are rejected.

Carousel images must have matching aspect ratios.

A carousel represents one published Instagram media
object, not an independent publication per image.

## Media Storage

Initial media storage uses repository-local files.

Media paths must pass existing Social Scheduler path
validation and file existence checks.

External media URLs are not supported by the initial
Instagram content validator.

Repository media is public when committed to the
public GitHub repository.

Do not store confidential or unreleased media in the
public repository.

GitHub media URLs use immutable commit SHAs.

Generating a media URL does not verify that the
corresponding file exists at that remote commit.

## FFmpeg and FFprobe

Install on macOS:

    brew install ffmpeg

Verify:

    ffmpeg -version
    ffprobe -version

FFprobe inspects actual media encoding, dimensions,
duration, frame rate, and audio properties.

Automated unit tests use mocked inspection results.

Real offline previews require FFprobe to be installed.

## Media Preparation

Convert an image to a portrait JPEG:

    npm run instagram:prepare -- image input.png output.jpg

Convert an image to a square JPEG:

    npm run instagram:prepare -- image input.png output.jpg square

Convert a video to the recommended reel profile:

    npm run instagram:prepare -- reel input.mov output.mp4

The preparation utility preserves the original input
file and refuses to overwrite existing output files.

Images and videos are fitted and padded rather than
automatically cropped.

Prepared media should still be validated through the
offline preview utility.

## Offline Preview

Preview a single-image example:

    npm run instagram:preview -- --file=examples/instagram/single-image.json

Preview a carousel:

    npm run instagram:preview -- --file=examples/instagram/carousel.json

Preview a reel:

    npm run instagram:preview -- --file=examples/instagram/reel.json

The preview utility:

- Reads example content.
- Resolves Instagram-specific overrides.
- Validates captions.
- Inspects local media.
- Reports compatibility warnings.
- Optionally generates commit-pinned media URLs.

It does not contact Instagram, publish content, modify
publication history, or change the input JSON.

Preview file access is restricted to examples/instagram
during the foundation milestone.

## Production Queue Integration

Instagram is supported by the universal publication engine.

After validating prepared media, Instagram entries can be
included in the active posts directory.

Instagram-specific captions, media, publication formats,
and schedules may override shared content properties.

Live publication requires the Instagram platform
configuration and runtime publishing controls to be enabled.

See docs/instagram-publishing.md for production controls
and live publication procedures.

## Testing

    npm run test:instagram-media
    npm run test:instagram-content
    npm run test:instagram-all
    npm test

## Future Enhancements

Potential future enhancements include:

- Cloudflare R2 media storage.
- Temporary signed media URLs.
- Larger video assets.
- Mixed-media carousels.
- Additional Instagram publication formats.
- Instagram-specific analytics collection.
- Social Intelligence integration.
