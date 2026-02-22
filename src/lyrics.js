const fs = require("node:fs/promises");
const path = require("node:path");
const { parse } = require("csv-parse/sync");
const readXlsxFile = require("read-excel-file/node");

const WORD_COLUMNS = ["word", "text", "lyric", "lyrics"];
const START_COLUMNS = ["start", "starttime", "start_time", "startsec", "start_s", "startms", "start_ms"];
const END_COLUMNS = ["end", "endtime", "end_time", "endsec", "end_s", "endms", "end_ms"];
const DURATION_COLUMNS = ["duration", "durationsec", "duration_s", "durationms", "duration_ms"];
const LINE_COLUMNS = ["line", "lineid", "line_id", "group", "row", "segment"];

async function loadLyrics({ lyricsFile, googleSheetUrl, sheetGid, autoTiming = false, audioDurationSec }) {
  if ((lyricsFile && googleSheetUrl) || (!lyricsFile && !googleSheetUrl)) {
    throw new Error("Provide exactly one lyric source: --lyrics-file OR --google-sheet-url");
  }

  const records = lyricsFile
    ? await readFromFile(lyricsFile)
    : await readFromGoogleSheet(googleSheetUrl, sheetGid);

  const { words, timingMode } = normalizeRecordsToWordTimeline(records, {
    autoTiming,
    audioDurationSec,
  });
  if (words.length === 0) {
    throw new Error("No timed words found after parsing the lyric source.");
  }

  return { words, timingMode };
}

async function readFromFile(filePath) {
  const absolute = path.resolve(filePath);
  const ext = path.extname(absolute).toLowerCase();

  if (ext === ".csv") {
    const raw = await fs.readFile(absolute, "utf8");
    return parseCsv(raw);
  }

  if (ext === ".xlsx" || ext === ".xls") {
    const rows = await readXlsxFile(absolute);
    return xlsxRowsToObjects(rows);
  }

  throw new Error("Unsupported lyric file type. Use .csv, .xlsx, or .xls");
}

async function readFromGoogleSheet(sheetUrl, gidOverride) {
  const csvUrl = buildGoogleSheetCsvExportUrl(sheetUrl, gidOverride);
  const response = await fetch(csvUrl);

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Failed to download Google Sheet CSV (${response.status} ${response.statusText}). ` +
        "Ensure the sheet is shared publicly or accessible. " +
        `Response: ${body.slice(0, 300)}`
    );
  }

  const csvText = await response.text();
  return parseCsv(csvText);
}

function parseCsv(csvText) {
  return parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
    relax_column_count: true,
  });
}

function xlsxRowsToObjects(rows) {
  if (!rows || rows.length === 0) {
    throw new Error("Excel file is empty.");
  }

  const headers = rows[0].map((cell) => String(cell ?? "").trim());
  if (headers.every((header) => !header)) {
    throw new Error("Excel header row is empty.");
  }

  const records = [];
  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const record = {};

    for (let i = 0; i < headers.length; i += 1) {
      const header = headers[i];
      if (!header) {
        continue;
      }
      record[header] = row[i];
    }

    if (!isRecordEmpty(record)) {
      records.push(record);
    }
  }

  return records;
}

function isRecordEmpty(record) {
  return Object.values(record).every((value) => {
    if (value === null || value === undefined) {
      return true;
    }
    return String(value).trim() === "";
  });
}

function buildGoogleSheetCsvExportUrl(sheetUrl, gidOverride) {
  let parsed;
  try {
    parsed = new URL(sheetUrl);
  } catch (error) {
    throw new Error(`Invalid Google Sheet URL: ${sheetUrl}`);
  }

  const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) {
    throw new Error("Could not find Google Sheet ID in URL.");
  }

  const hashGidMatch = parsed.hash.match(/gid=(\d+)/);
  const gid = gidOverride ?? parsed.searchParams.get("gid") ?? hashGidMatch?.[1] ?? "0";

  return `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv&gid=${gid}`;
}

function normalizeRecordsToWordTimeline(records, { autoTiming = false, audioDurationSec } = {}) {
  if (!records || records.length === 0) {
    throw new Error("Lyric source has no rows.");
  }

  const keyLookup = buildNormalizedKeyLookup(records);
  const wordKey = findKey(keyLookup, WORD_COLUMNS);
  const startKey = findKey(keyLookup, START_COLUMNS);
  const endKey = findKey(keyLookup, END_COLUMNS);
  const durationKey = findKey(keyLookup, DURATION_COLUMNS);
  const lineKey = findKey(keyLookup, LINE_COLUMNS);

  if (!wordKey) {
    throw new Error(`Missing word column. Supported names: ${WORD_COLUMNS.join(", ")}`);
  }
  const hasManualTimingColumns = Boolean(startKey && (endKey || durationKey));
  const shouldUseAutoTiming = autoTiming || !hasManualTimingColumns;

  if (shouldUseAutoTiming) {
    if (!Number.isFinite(audioDurationSec) || audioDurationSec <= 0) {
      throw new Error(
        "Automatic timing requires a valid audio duration. Check your --audio file and ffprobe setup."
      );
    }

    const words = buildAutoTimedWords(records, {
      wordKey,
      lineKey,
      audioDurationSec,
    });
    assignAutomaticLineIds(words);
    return { words, timingMode: "auto" };
  }

  const words = parseManualTimedWords(records, {
    wordKey,
    startKey,
    endKey,
    durationKey,
    lineKey,
  });
  assignAutomaticLineIds(words);
  return { words, timingMode: "manual" };
}

function parseManualTimedWords(records, { wordKey, startKey, endKey, durationKey, lineKey }) {
  const words = [];
  let sequence = 0;

  records.forEach((record, index) => {
    const rowNumber = index + 2;
    const rawText = String(record[wordKey] ?? "").trim();
    if (!rawText) {
      return;
    }

    const startSec = parseTimeToSeconds(record[startKey], normalizeHeader(startKey));
    if (!Number.isFinite(startSec)) {
      throw new Error(`Row ${rowNumber}: invalid start time "${record[startKey]}"`);
    }

    let endSec = endKey ? parseTimeToSeconds(record[endKey], normalizeHeader(endKey)) : null;
    if (!Number.isFinite(endSec) && durationKey) {
      const durationSec = parseTimeToSeconds(record[durationKey], normalizeHeader(durationKey));
      if (Number.isFinite(durationSec)) {
        endSec = startSec + durationSec;
      }
    }

    if (!Number.isFinite(endSec)) {
      throw new Error(`Row ${rowNumber}: invalid end time/duration`);
    }

    if (endSec <= startSec) {
      endSec = startSec + 0.08;
    }

    const tokens = rawText.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      return;
    }

    const lineIdFromSheet = lineKey ? String(record[lineKey] ?? "").trim() : "";
    const baseLineId =
      lineIdFromSheet ||
      (lineKey ? `line-${rowNumber}` : tokens.length > 1 ? `row-${rowNumber}` : null);

    if (tokens.length === 1) {
      words.push({
        word: tokens[0],
        startSec,
        endSec,
        lineId: baseLineId,
        order: sequence,
      });
      sequence += 1;
      return;
    }

    const segmentDuration = (endSec - startSec) / tokens.length;
    tokens.forEach((token, tokenIndex) => {
      const tokenStart = startSec + segmentDuration * tokenIndex;
      const tokenEnd = tokenIndex === tokens.length - 1 ? endSec : startSec + segmentDuration * (tokenIndex + 1);

      words.push({
        word: token,
        startSec: tokenStart,
        endSec: tokenEnd,
        lineId: baseLineId || `row-${rowNumber}`,
        order: sequence,
      });
      sequence += 1;
    });
  });

  words.sort((a, b) => a.startSec - b.startSec || a.order - b.order);
  return words;
}

function buildAutoTimedWords(records, { wordKey, lineKey, audioDurationSec }) {
  const entries = [];
  let sequence = 0;

  records.forEach((record, index) => {
    const rowNumber = index + 2;
    const rawText = String(record[wordKey] ?? "").trim();
    if (!rawText) {
      return;
    }

    const tokens = rawText.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      return;
    }

    const lineIdFromSheet = lineKey ? String(record[lineKey] ?? "").trim() : "";
    const lineId = lineIdFromSheet || `row-${rowNumber}`;

    for (const token of tokens) {
      entries.push({
        word: token,
        lineId,
        order: sequence,
        weight: estimateWordWeight(token),
      });
      sequence += 1;
    }
  });

  if (entries.length === 0) {
    return [];
  }

  const startPadding = audioDurationSec > 1.5 ? 0.15 : 0;
  const endPadding = audioDurationSec > 1.5 ? 0.15 : 0;
  let usableDuration = audioDurationSec - startPadding - endPadding;
  if (!Number.isFinite(usableDuration) || usableDuration <= 0) {
    usableDuration = audioDurationSec;
  }

  const minPerWord = 0.08;
  const minTotal = minPerWord * entries.length;
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const canApplyMinimum = minTotal < usableDuration;
  const variableDuration = canApplyMinimum ? usableDuration - minTotal : usableDuration;

  let cursor = startPadding;
  const words = entries.map((entry, index) => {
    const weightRatio = totalWeight > 0 ? entry.weight / totalWeight : 1 / entries.length;
    const duration = (canApplyMinimum ? minPerWord : 0) + variableDuration * weightRatio;
    const startSec = cursor;
    const isLast = index === entries.length - 1;
    const endSec = isLast ? startPadding + usableDuration : startSec + duration;

    cursor = endSec;

    return {
      word: entry.word,
      startSec,
      endSec,
      lineId: entry.lineId,
      order: entry.order,
    };
  });

  return words;
}

function estimateWordWeight(token) {
  const cleanLength = token.replace(/[^\p{L}\p{N}]+/gu, "").length;
  const baseWeight = Math.max(1, cleanLength);

  if (/[.!?]$/.test(token)) {
    return baseWeight + 2;
  }

  if (/[,;:]$/.test(token)) {
    return baseWeight + 1;
  }

  return baseWeight;
}

function buildNormalizedKeyLookup(records) {
  const map = new Map();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      const normalized = normalizeHeader(key);
      if (normalized && !map.has(normalized)) {
        map.set(normalized, key);
      }
    }
  }
  return map;
}

function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function findKey(keyLookup, candidates) {
  for (const candidate of candidates) {
    if (keyLookup.has(candidate)) {
      return keyLookup.get(candidate);
    }
  }
  return null;
}

function parseTimeToSeconds(value, normalizedColumnName) {
  if (value === null || value === undefined || value === "") {
    return Number.NaN;
  }

  const isMillisecondsColumn = normalizedColumnName.includes("ms");

  if (value instanceof Date) {
    return value.getUTCHours() * 3600 + value.getUTCMinutes() * 60 + value.getUTCSeconds() + value.getUTCMilliseconds() / 1000;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return isMillisecondsColumn ? value / 1000 : value;
  }

  const raw = String(value).trim();
  if (!raw) {
    return Number.NaN;
  }

  if (/^-?\d+(\.\d+)?$/u.test(raw)) {
    const numeric = Number(raw);
    return isMillisecondsColumn ? numeric / 1000 : numeric;
  }

  const msMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*ms$/iu);
  if (msMatch) {
    return Number(msMatch[1]) / 1000;
  }

  const secMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*s$/iu);
  if (secMatch) {
    return Number(secMatch[1]);
  }

  if (raw.includes(":")) {
    const parts = raw.split(":");
    if (parts.some((part) => part.trim() === "" || Number.isNaN(Number(part)))) {
      return Number.NaN;
    }

    return parts.reduce((totalSeconds, part) => totalSeconds * 60 + Number(part), 0);
  }

  return Number.NaN;
}

function assignAutomaticLineIds(words) {
  let autoLineIndex = 1;
  let wordsInCurrentLine = 0;

  for (const word of words) {
    if (word.lineId) {
      continue;
    }

    word.lineId = `auto-${autoLineIndex}`;
    wordsInCurrentLine += 1;

    if (/[.!?]$/.test(word.word) || wordsInCurrentLine >= 8) {
      autoLineIndex += 1;
      wordsInCurrentLine = 0;
    }
  }
}

module.exports = {
  loadLyrics,
};
