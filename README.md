# YouTube Karaoke Word Highlighting

Generate karaoke videos where each word is highlighted in sync with the song, using lyric timing from:

- Excel (`.xlsx`, `.xls`)
- CSV
- Google Sheets URL

Then optionally upload the rendered video to YouTube.

## What this project does

1. Reads timed lyrics from Excel/CSV/Google Sheets.
2. Builds an `.ass` subtitle track where the currently sung word is highlighted.
3. Renders an `.mp4` karaoke video with FFmpeg.
4. Optionally uploads the video to YouTube.

## Requirements

- Node.js 20+
- `ffmpeg` and `ffprobe` available in PATH

Install dependencies:

```bash
npm install
```

## Lyric file format

Use these columns (header names are case-insensitive):

- `word` (or `text`, `lyrics`)
- `start` (or `start_time`, `start_ms`)
- `end` (or `end_time`, `end_ms`) **or** `duration`
- `line` (optional, recommended for controlling line grouping)

### Automatic timing (no manual start/end needed)

If your sheet has only lyric text (for example just `line` + `word/text`), the tool now auto-generates timings using audio duration.

- If timing columns are missing, it uses **automatic timing** by default.
- You can force automatic timing even when timing columns exist using `--auto-timing`.
- Word durations are estimated from word length and punctuation.

### Notes

- Best quality: one row per word.
- If a row contains multiple words in `word/text`, the tool splits timing evenly across those words.
- Time formats accepted:
  - seconds: `12.5`
  - milliseconds (if column name has `ms`, or value like `12500ms`)
  - clock format: `mm:ss.xx` or `hh:mm:ss.xx`

See: `examples/lyrics-template.csv`
See auto-timing template: `examples/lyrics-text-only.csv`

## Usage

### 1) From Excel/CSV file

```bash
npm run karaoke -- \
  --audio ./assets/song.mp3 \
  --background ./assets/background.jpg \
  --lyrics-file ./examples/lyrics-template.csv \
  --title "My Karaoke Song" \
  --video-output ./output/song-karaoke.mp4
```

### 2) From Google Sheets URL

```bash
npm run karaoke -- \
  --audio ./assets/song.mp3 \
  --background ./assets/background.jpg \
  --google-sheet-url "https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit#gid=0" \
  --title "My Karaoke Song" \
  --video-output ./output/song-karaoke.mp4
```

> Google Sheet must be publicly accessible (or at least accessible by the runtime identity) so CSV export works.

### 2b) Force auto timing from sheet text

```bash
npm run karaoke -- \
  --audio ./assets/song.mp3 \
  --google-sheet-url "https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit#gid=0" \
  --auto-timing \
  --title "My Karaoke Song"
```

### 3) Generate subtitles only (no render)

```bash
npm run karaoke -- \
  --audio ./assets/song.mp3 \
  --lyrics-file ./examples/lyrics-template.csv \
  --ass-output ./output/song.ass \
  --dry-run
```

## Upload to YouTube

After rendering, add `--upload` and set auth environment variables.

### Option A: Use a ready access token

```bash
export YT_ACCESS_TOKEN="<oauth_access_token>"
```

### Option B: Use refresh token (recommended for automation)

```bash
export YT_CLIENT_ID="<google_oauth_client_id>"
export YT_CLIENT_SECRET="<google_oauth_client_secret>"
export YT_REFRESH_TOKEN="<refresh_token_with_youtube_upload_scope>"
```

Then run:

```bash
npm run karaoke -- \
  --audio ./assets/song.mp3 \
  --background ./assets/background.jpg \
  --lyrics-file ./examples/lyrics-template.csv \
  --title "My Karaoke Song" \
  --description "Auto-generated karaoke video" \
  --privacy unlisted \
  --upload
```

## Output

- Subtitle file: `./output/karaoke.ass`
- Video file: `./output/karaoke.mp4`

