const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

async function uploadVideoToYouTube({
  videoPath,
  title,
  description = "",
  privacyStatus = "private",
  tags = [],
  categoryId = "10",
}) {
  const absoluteVideoPath = path.resolve(videoPath);
  const fileStat = await fsp.stat(absoluteVideoPath);
  const accessToken = await getAccessTokenFromEnvironment();

  const metadata = {
    snippet: {
      title,
      description,
      tags,
      categoryId,
    },
    status: {
      privacyStatus,
    },
  };

  const uploadSessionResponse = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileStat.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify(metadata),
    }
  );

  if (!uploadSessionResponse.ok) {
    const details = await uploadSessionResponse.text();
    throw new Error(
      `Failed to start YouTube upload session (${uploadSessionResponse.status} ${uploadSessionResponse.statusText}): ${details.slice(0, 500)}`
    );
  }

  const uploadUrl = uploadSessionResponse.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube upload session did not return a resumable upload URL.");
  }

  const videoStream = fs.createReadStream(absoluteVideoPath);
  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Length": String(fileStat.size),
      "Content-Type": "video/mp4",
    },
    body: videoStream,
    duplex: "half",
  });

  if (!uploadResponse.ok) {
    const details = await uploadResponse.text();
    throw new Error(
      `Video upload failed (${uploadResponse.status} ${uploadResponse.statusText}): ${details.slice(0, 500)}`
    );
  }

  const result = await uploadResponse.json();
  return {
    id: result.id,
    url: result.id ? `https://www.youtube.com/watch?v=${result.id}` : null,
    raw: result,
  };
}

async function getAccessTokenFromEnvironment() {
  if (process.env.YT_ACCESS_TOKEN) {
    return process.env.YT_ACCESS_TOKEN;
  }

  const clientId = process.env.YT_CLIENT_ID;
  const clientSecret = process.env.YT_CLIENT_SECRET;
  const refreshToken = process.env.YT_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Missing YouTube credentials. Set YT_ACCESS_TOKEN OR set YT_CLIENT_ID, YT_CLIENT_SECRET, and YT_REFRESH_TOKEN."
    );
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!tokenResponse.ok) {
    const details = await tokenResponse.text();
    throw new Error(
      `Failed to refresh OAuth token (${tokenResponse.status} ${tokenResponse.statusText}): ${details.slice(0, 500)}`
    );
  }

  const payload = await tokenResponse.json();
  if (!payload.access_token) {
    throw new Error("OAuth token response missing access_token.");
  }

  return payload.access_token;
}

module.exports = {
  uploadVideoToYouTube,
};
