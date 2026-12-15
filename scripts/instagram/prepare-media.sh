
#!/usr/bin/env bash

set -euo pipefail

# ==================================================
# USAGE
# ==================================================

usage() {
  cat <<'EOF'
Instagram Media Preparation

Usage:

  bash scripts/instagram/prepare-media.sh \
    image INPUT OUTPUT [portrait|square|landscape]

  bash scripts/instagram/prepare-media.sh \
    reel INPUT OUTPUT

Examples:

  bash scripts/instagram/prepare-media.sh \
    image source.png media/instagram/slide-01.jpg

  bash scripts/instagram/prepare-media.sh \
    reel source.mov media/instagram/demo.mp4

Image profiles:

  portrait    1080 x 1350 (default)
  square      1080 x 1080
  landscape   1080 x 566

Reel profile:

  1080 x 1920
  H.264
  yuv420p
  30 fps
  AAC audio when available

Existing output files will not be overwritten.
EOF
}

fail() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

# ==================================================
# ARGUMENT VALIDATION
# ==================================================

if [[ "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ "$#" -lt 3 || "$#" -gt 4 ]]; then
  usage
  exit 1
fi

mode="$1"
input="$2"
output="$3"
profile="${4:-portrait}"

case "$mode" in
  image|reel)
    ;;
  *)
    fail "Mode must be image or reel."
    ;;
esac

if [[ "$mode" == "reel" && "$#" -ne 3 ]]; then
  fail "Reels do not accept an image profile."
fi

if [[ ! -f "$input" ]]; then
  fail "Input file does not exist."
fi

if [[ -e "$output" || -L "$output" ]]; then
  fail "Output already exists. Choose a new filename."
fi

command -v ffmpeg >/dev/null 2>&1 ||
  fail "FFmpeg is not installed."

command -v ffprobe >/dev/null 2>&1 ||
  fail "FFprobe is not installed."

# Convert paths to absolute paths so
# filenames beginning with a hyphen
# cannot be interpreted as options.

input_dir="$(cd "$(dirname -- "$input")" && pwd -P)"
input="$input_dir/$(basename -- "$input")"

output_dir="$(dirname -- "$output")"

mkdir -p -- "$output_dir"

output_dir="$(cd "$output_dir" && pwd -P)"
output="$output_dir/$(basename -- "$output")"

temp_dir="$(mktemp -d "$output_dir/.instagram-prepare.XXXXXX")"

cleanup() {
  rm -rf -- "$temp_dir"
}

trap cleanup EXIT

# ==================================================
# IMAGE PREPARATION
# ==================================================

if [[ "$mode" == "image" ]]; then

  case "$output" in
    *.jpg|*.jpeg|*.JPG|*.JPEG)
      ;;
    *)
      fail "Image output must use a JPEG extension."
      ;;
  esac

  case "$profile" in
    portrait)
      width=1080
      height=1350
      ;;

    square)
      width=1080
      height=1080
      ;;

    landscape)
      width=1080
      height=566
      ;;

    *)
      fail "Unknown image profile."
      ;;
  esac

  temporary="$temp_dir/prepared.jpg"

  filter="scale=${width}:${height}:force_original_aspect_ratio=decrease"
  filter="${filter},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=white"
  filter="${filter},setsar=1"

  printf '\nPreparing Instagram image...\n'

  ffmpeg \
    -hide_banner \
    -loglevel error \
    -nostdin \
    -n \
    -protocol_whitelist file \
    -i "$input" \
    -map 0:v:0 \
    -frames:v 1 \
    -vf "$filter" \
    -c:v mjpeg \
    -q:v 2 \
    -map_metadata -1 \
    -update 1 \
    "$temporary"

  bytes="$(wc -c < "$temporary" | tr -d '[:space:]')"

  if [[ "$bytes" -gt 8000000 ]]; then
    fail "Prepared JPEG exceeds 8 MB."
  fi

fi

# ==================================================
# REEL PREPARATION
# ==================================================

if [[ "$mode" == "reel" ]]; then

  case "$output" in
    *.mp4|*.MP4)
      ;;
    *)
      fail "Reel output must use an MP4 extension."
      ;;
  esac

  temporary="$temp_dir/prepared.mp4"

  filter="scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2"
  filter="${filter},pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black"
  filter="${filter},setsar=1,fps=30"

  printf '\nPreparing Instagram reel...\n'

  ffmpeg \
    -hide_banner \
    -loglevel error \
    -nostdin \
    -n \
    -protocol_whitelist file \
    -i "$input" \
    -map 0:v:0 \
    -map '0:a:0?' \
    -vf "$filter" \
    -c:v libx264 \
    -preset medium \
    -crf 23 \
    -maxrate 8M \
    -bufsize 16M \
    -pix_fmt yuv420p \
    -c:a aac \
    -b:a 128k \
    -ar 48000 \
    -ac 2 \
    -movflags +faststart \
    -map_metadata -1 \
    "$temporary"

  bytes="$(wc -c < "$temporary" | tr -d '[:space:]')"

  if [[ "$bytes" -gt 41943040 ]]; then
    fail "Prepared Reel exceeds the 40 MiB repository limit."
  fi

  duration="$(
    ffprobe \
      -v error \
      -show_entries format=duration \
      -of default=noprint_wrappers=1:nokey=1 \
      "$temporary"
  )"

  if ! awk -v d="$duration" \
    'BEGIN { exit !(d >= 3 && d <= 900) }'
  then
    fail "Prepared Reel must be between 3 and 900 seconds."
  fi

fi

# ==================================================
# FINAL INSPECTION
# ==================================================

printf '\nPrepared media information:\n'

ffprobe \
  -v error \
  -show_entries \
  stream=codec_name,width,height,pix_fmt,avg_frame_rate:format=duration,size \
  -of json \
  "$temporary"

# The temporary file is in the same
# filesystem as the destination.
# A hard link fails if the destination
# already exists, avoiding overwrite.

ln -- "$temporary" "$output" ||
  fail "Could not create output without overwriting."

printf '\nMedia preparation complete.\n'
printf 'Output: %s\n' "$output"
printf 'Original file was not modified.\n'
printf 'Run instagram:preview before queueing.\n'
