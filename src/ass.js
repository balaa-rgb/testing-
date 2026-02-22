function buildAssKaraoke(words, { title = "Karaoke" } = {}) {
  const groupedLines = groupWordsByLine(words);
  const dialogueEntries = [];

  for (const lineWords of groupedLines) {
    for (let index = 0; index < lineWords.length; index += 1) {
      const current = lineWords[index];
      const lineText = renderHighlightedLine(lineWords, index);

      dialogueEntries.push(
        `Dialogue: 0,${formatAssTime(current.startSec)},${formatAssTime(current.endSec)},Default,,0,0,0,,${lineText}`
      );
    }
  }

  return [
    "[Script Info]",
    `Title: ${sanitizeHeaderValue(title)}`,
    "ScriptType: v4.00+",
    "PlayResX: 1920",
    "PlayResY: 1080",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    "Style: Default,Arial,58,&H00FFFFFF,&H0000FFFF,&H00000000,&H70000000,0,0,0,0,100,100,0,0,1,3,0,2,60,60,80,1",
    "",
    "[Events]",
    "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text",
    ...dialogueEntries,
    "",
  ].join("\n");
}

function groupWordsByLine(words) {
  const orderedGroups = [];
  const byLine = new Map();

  for (const word of words) {
    if (!byLine.has(word.lineId)) {
      const group = [];
      byLine.set(word.lineId, group);
      orderedGroups.push(group);
    }

    byLine.get(word.lineId).push(word);
  }

  return orderedGroups;
}

function renderHighlightedLine(lineWords, activeIndex) {
  return lineWords
    .map((word, index) => {
      const escapedWord = escapeAssText(word.word);
      if (index === activeIndex) {
        return `{\\c&H0000FFFF&\\b1}${escapedWord}{\\rDefault}`;
      }
      return escapedWord;
    })
    .join(" ");
}

function escapeAssText(input) {
  return String(input)
    .replace(/\\/g, "\\\\")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/\n/g, "\\N");
}

function sanitizeHeaderValue(input) {
  return String(input).replace(/\r?\n/g, " ").trim();
}

function formatAssTime(totalSeconds) {
  const centiseconds = Math.max(0, Math.round(totalSeconds * 100));
  const hours = Math.floor(centiseconds / 360000);
  const minutes = Math.floor((centiseconds % 360000) / 6000);
  const seconds = Math.floor((centiseconds % 6000) / 100);
  const hundredths = centiseconds % 100;

  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(
    hundredths
  ).padStart(2, "0")}`;
}

module.exports = {
  buildAssKaraoke,
};
