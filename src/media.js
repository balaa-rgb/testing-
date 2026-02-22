const { spawn } = require("node:child_process");

async function probeDurationSeconds(mediaPath) {
  const args = [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    mediaPath,
  ];

  const output = await runProcess("ffprobe", args, { captureStdout: true });
  const duration = Number(output.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`Unable to detect media duration with ffprobe for "${mediaPath}".`);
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

module.exports = {
  probeDurationSeconds,
};
