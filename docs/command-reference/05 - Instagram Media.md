# Instagram media preparation and preview

## Prepare files (local writes, no publication)
```bash
npm run instagram:prepare -- --help
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/slide.jpg
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/square.jpg square
npm run instagram:prepare -- image ~/Downloads/slide.png media/instagram/wide.jpg landscape
npm run instagram:prepare -- reel ~/Downloads/demo.mov media/instagram/demo.mp4
```
Syntax: `image INPUT OUTPUT [portrait|square|landscape]` or `reel INPUT OUTPUT`. Portrait default 1080×1350; square 1080×1080; landscape 1080×566. Reels 1080×1920 H.264, yuv420p, 30 fps, AAC if present. Pads rather than crops. Refuses overwrite. Inspect results visually.

```bash
mkdir -p media/instagram/home-systems
for input in "$HOME"/Downloads/gdd-carousel/*.png; do
  [ -f "$input" ] || continue
  name="$(basename "$input" .png)"
  npm run instagram:prepare -- image "$input" "media/instagram/home-systems/${name}.jpg" portrait || break
done
```
## Inspect encoding
```bash
ffprobe -v error -show_streams -show_format -of json media/instagram/demo.mp4
ffprobe -v error -show_entries stream=width,height,codec_name -of json media/instagram/slide.jpg
ls -lh media/instagram
du -sh media/instagram
open media/instagram
```
## Offline example previews
```bash
npm run instagram:preview -- --help
npm run instagram:preview -- --file=examples/instagram/single-image.json
npm run instagram:preview -- --file=examples/instagram/carousel.json
npm run instagram:preview -- --file=examples/instagram/reel.json
npm run instagram:preview -- --file=examples/instagram/carousel.json --post-id=gdd-instagram-example-carousel-001
```
| Flag | Meaning |
|---|---|
| --file=PATH | required JSON array in examples/instagram/ |
| --post-id=ID | optional exact content ID |
| --repository=OWNER/REPO | optional public URL generation; pair with ref |
| --ref=SHA | full 40-character commit SHA |
| --help | usage |

For active queue entries use targeted `post:dry-run`, not `instagram:preview`.

## Public media URLs
```bash
REPO="$(gh repo view --json nameWithOwner --jq '.nameWithOwner')"
SHA="$(git rev-parse HEAD)"
npm run instagram:preview -- --file=examples/instagram/carousel.json --repository="$REPO" --ref="$SHA"
curl --head --fail --silent --show-error "https://raw.githubusercontent.com/$REPO/$SHA/media/instagram/example-image.jpg"
```
Use pushed commit and actual paths. HTTP 200 is evidence of public access, not Meta ingestion success. Never commit private or unreleased assets unintentionally.

## Synthetic test assets (only if needed; do not publish these)
```bash
mkdir -p media/instagram
ffmpeg -hide_banner -loglevel error -n -f lavfi \
  -i 'color=c=0x61745F:s=1080x1350' -frames:v 1 -c:v mjpeg \
  -q:v 2 -threads 1 -update 1 media/instagram/example-image.jpg
ffmpeg -hide_banner -loglevel error -n -f lavfi \
  -i 'color=c=0x293D38:s=1080x1920:r=30' \
  -f lavfi -i 'anullsrc=r=48000:cl=stereo' -t 5 \
  -c:v libx264 -preset fast -crf 23 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart media/instagram/example-reel.mp4
```
`-n` refuses overwrite; `-t 5` limits video to 5 seconds. Scheduler policy: JPEG ≤8 MB, width 320–1440, 4:5–1.91:1; carousel 2–10 matching images; MP4 Reel ≤40 MiB, 3–900 s, 23–60 fps, H.264; caption ≤2200 UTF-16 units, ≤5 hashtags. These are repository compatibility limits, not an exhaustive description of Meta's API. Run preview after preparing.
