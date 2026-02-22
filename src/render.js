const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);

async function renderVideo({ audioPath, backgroundPath, assPath, outputPath, resolution = "1920x1080" }) {
  const absoluteAudio = path.resolve(audioPath);
  const absoluteAss = path.resolve(assPath);
  const absoluteOutput = path.resolve(outputPath);
  const absoluteBackground = backgroundPath ? path.resolve(backgroundPath) : null;

  await fs.mkdir(path.dirname(absoluteOutput), { recursive: true });

  const args = ["-y"];

  if (!absoluteBackground) {
    const duration = await probeDurationSeconds(absoluteAudio);
    args.push("-f", "lavfi", "-i", `color=c=black:s=${resolution}:r=30:d=${duration.toFixed(3)}`);
  } else if (isImageFile(absoluteBackground)) {
    args.push("-loop", "1", "-i", absoluteBackground);
  } else {
    args.push("-stream_loop", "-1", "-i", absoluteBackground);
  }

  args.push("-i", absoluteAudio);
  args.push("-vf", `ass=${escapeFfmpegFilterPath(absoluteAss)}`);
  args.push("-map", "0:v:0", "-map", "1:a:0");
  args.push("-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p");
  args.push("-c:a", "aac", "-b:a", "192k", "-shortest");

  if (absoluteBackground && isImageFile(absoluteBackground)) {
    args.push("-tune", "stillimage");
  }

  args.push(absoluteOutput);

  await runProcess("ffmpeg", args);
}

function isImageFile(filePath) {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

async function probeDurationSeconds(audioPath) {
  const args = [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    audioPath,
  ];

  const output = await runProcess("ffprobe", args, { captureStdout: true });
  const duration = Number(output.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("Unable to detect audio duration with ffprobe.");
  }
  return duration;
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: options.captureStdout ? ["ignore", "pipe", "pipe"] : "inherit",
    });

    let stdout = "";
    let stderr = "";

    if (options.captureStdout) {
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
    }

    child.on("error", (error) => {
      if (error.code === "ENOENT") {
        reject(new Error(`${command} is not installed or not in PATH.`));
        return;
      }
      reject(error);
    });

    child.on("close", (exitCode) => {
      if (exitCode === 0) {
        resolve(stdout);
        return;
      }

      reject(
        new Error(
          `${command} exited with code ${exitCode}.` + (stderr ? `\n${stderr.slice(0, 1200)}` : "")
        )
      );
    });
  });
}

function escapeFfmpegFilterPath(filePath) {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/,/g, "\\,");
}

module.exports = {
  renderVideo,
};
