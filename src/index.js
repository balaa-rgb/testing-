#!/usr/bin/env node
const fs = require("node:fs/promises");
const path = require("node:path");
const { program } = require("commander");
const { loadLyrics } = require("./lyrics");
const { buildAssKaraoke } = require("./ass");
const { renderVideo } = require("./render");
const { uploadVideoToYouTube } = require("./youtube");
const { probeDurationSeconds } = require("./media");

program
  .name("youtube-karaoke")
  .description("Create word-highlighted karaoke videos from Excel/Google Sheets and optionally upload to YouTube.")
  .requiredOption("--audio <path>", "Path to song audio file")
  .option("--background <path>", "Path to background image/video (optional; defaults to black screen)")
  .option("--lyrics-file <path>", "Path to lyrics timing file (.csv/.xlsx/.xls)")
  .option("--google-sheet-url <url>", "Google Sheets URL to read lyrics from")
  .option("--sheet-gid <gid>", "Google Sheets gid (worksheet/tab id)")
  .option("--auto-timing", "Automatically estimate lyric timings from audio duration")
  .option("--ass-output <path>", "Output path for generated ASS subtitles", "./output/karaoke.ass")
  .option("--video-output <path>", "Output path for rendered karaoke video", "./output/karaoke.mp4")
  .option("--title <text>", "Video title", "Karaoke")
  .option("--description <text>", "Video description", "")
  .option("--privacy <status>", "YouTube privacy status: private | unlisted | public", "private")
  .option("--tags <csv>", "Comma-separated YouTube tags")
  .option("--upload", "Upload rendered video to YouTube")
  .option("--dry-run", "Only create ASS subtitles, skip rendering and upload");

main().catch((error) => {
  console.error(`\nERROR: ${error.message}`);
  process.exit(1);
});

async function main() {
  program.parse();
  const options = program.opts();

  validateOptions(options);

  const audioDurationSec = await probeDurationSeconds(path.resolve(options.audio));

  const { words, timingMode } = await loadLyrics({
    lyricsFile: options.lyricsFile,
    googleSheetUrl: options.googleSheetUrl,
    sheetGid: options.sheetGid,
    autoTiming: options.autoTiming,
    audioDurationSec,
  });

  const assContent = buildAssKaraoke(words, { title: options.title });
  const assOutputPath = path.resolve(options.assOutput);
  await fs.mkdir(path.dirname(assOutputPath), { recursive: true });
  await fs.writeFile(assOutputPath, assContent, "utf8");
  console.log(`Generated subtitle track: ${assOutputPath}`);
  console.log(`Loaded ${words.length} timed words.`);
  console.log(`Timing mode: ${timingMode}`);

  if (options.dryRun) {
    console.log("Dry run complete. Rendering/upload skipped.");
    return;
  }

  const videoOutputPath = path.resolve(options.videoOutput);
  await renderVideo({
    audioPath: options.audio,
    backgroundPath: options.background,
    assPath: assOutputPath,
    outputPath: videoOutputPath,
  });
  console.log(`Rendered karaoke video: ${videoOutputPath}`);

  if (!options.upload) {
    return;
  }

  const tags = options.tags
    ? options.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    : [];

  const uploadResult = await uploadVideoToYouTube({
    videoPath: videoOutputPath,
    title: options.title,
    description: options.description,
    privacyStatus: options.privacy,
    tags,
  });

  console.log(`YouTube upload complete: ${uploadResult.url ?? uploadResult.id}`);
}

function validateOptions(options) {
  const hasLyricsFile = Boolean(options.lyricsFile);
  const hasGoogleSheet = Boolean(options.googleSheetUrl);
  if (hasLyricsFile === hasGoogleSheet) {
    throw new Error("Pass exactly one lyric input: --lyrics-file OR --google-sheet-url");
  }

  const validPrivacy = new Set(["private", "unlisted", "public"]);
  if (!validPrivacy.has(options.privacy)) {
    throw new Error('Invalid --privacy value. Use one of: "private", "unlisted", "public"');
  }
}
