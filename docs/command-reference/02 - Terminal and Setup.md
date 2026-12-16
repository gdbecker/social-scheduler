# Terminal and setup (macOS)

```bash
pwd
ls -la
cd ~/GitHub/social-scheduler
cd ..
open .
clear
```
`~` is home; `.` current directory; `..` parent. Quote paths with spaces. `Ctrl+C` interrupts foreground commands; it cannot undo a remote action. Up arrow recalls history; avoid putting credentials there.

## Tools
```bash
command -v node npm git gh ffmpeg ffprobe
node --version
npm --version
git --version
gh --version
ffmpeg -version
ffprobe -version
```
If missing and Homebrew is installed: `brew install gh ffmpeg` (install only needed packages). For existing nvm setup:
```bash
nvm install 24
nvm use
npm ci
```
`npm ci` installs from lockfile and replaces node_modules; `npm install` may change the lockfile, so reserve it for deliberate dependency work. `npm run` lists scripts. `npm test` runs Node test discovery.

## Shell syntax
```bash
TARGET_PLATFORM=instagram npm run post:dry-run
npm run analytics:export -- --days=7 --platform=instagram
```
Prefix variables apply to that command only and override .env values. `export NAME=value` persists for the shell session; `unset NAME` clears the shell override (a .env value may still load). `&&` runs the next command only if the first succeeds. `\` at end of a shell line continues the command; no trailing spaces. `$(...)` captures command output. `echo $?` shows the previous command’s exit status. Use `man git`, `git help tag`, `gh workflow run --help`, `npm help run-script` for general help. Not every repository script implements `--help`.

## Files and archives
```bash
mkdir -p media/instagram/home-systems
ls -lh media/instagram
du -sh media/instagram
unzip -l ~/Downloads/social-scheduler-v1.2.0-release-corrections.zip
```
To apply a trusted replacement archive, first back up uncommitted work, inspect entries, then from repo root use `unzip -o ~/Downloads/social-scheduler-v1.2.0-release-corrections.zip -d .`. `-o` overwrites matching files; never extract an unknown archive blindly. `open filename` opens in default app. `cp source destination` copies; `mv source destination` moves and may overwrite; `rm -i filename` prompts before deletion. Avoid `rm -rf` for routine work.

## JSON syntax
```bash
node --input-type=module -e 'import fs from "node:fs"; JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log("Valid JSON")' posts/garretts-dev-desk/01_2027.json
npm run queue:audit
```
JSON parsing only checks syntax. Queue audit checks application rules.
