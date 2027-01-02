import dayjs from "dayjs";
import filenamify from "filenamify";
import path from "path";

const INVALID_CHAR_REPLACE = "_";

// Keep letters, combining marks and numbers from any script. Emoji modifiers
// count as marks too, but would be left behind invisibly without their emoji.
const SPECIAL_CHARS_REGEX = /[^\p{L}\p{M}\p{N}\s\u200C\u200D]|[\uFE0E\uFE0F\u20E3]/gu;

// Zero-width joiners are part of the spelling in scripts such as Persian and
// Sinhala. Drop them elsewhere, like in emoji or Latin text, where they would
// only be invisible leftovers.
const STRAY_JOINERS_REGEX =
  /(?<![\p{L}\p{M}])[\u200C\u200D]|[\u200C\u200D](?![\p{L}\p{M}])|[\u200C\u200D](?=\p{Script=Latin})/gu;

const FILTER_FUNCTIONS = {
  strip: (val) => val.replace(/\s+/g, ""),
  strip_special: (val) => val.replace(STRAY_JOINERS_REGEX, "").replace(SPECIAL_CHARS_REGEX, ""),
  underscore: (val) => val.replace(/\s+/g, "_"),
  dash: (val) => val.replace(/\s+/g, "-"),
  camelcase: (val) =>
    val
      .split(/\s+/)
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ""))
      .join(""),
  lowercase: (val) => val.toLowerCase(),
  uppercase: (val) => val.toUpperCase(),
  trim: (val) => val.trim(),
};

const applyFilters = (value, filterStr) => {
  if (!filterStr) {
    return value;
  }

  const filters = filterStr.slice(1).split("|");
  return filters.reduce((val, filter) => {
    const filterFn = FILTER_FUNCTIONS[filter];
    return filterFn ? filterFn(val) : val;
  }, value);
};

const TEMPLATE_REGEX = /{{(\w+)(\|[^}]+)?}}/g;
const customRegexCache = new Map();

const MAX_LENGTH_FILENAME = process.env.MAX_LENGTH_FILENAME
  ? parseInt(process.env.MAX_LENGTH_FILENAME)
  : 255;

// Linux filesystems usually limit names to 255 bytes, while macOS and Windows
// count characters. This is separate from MAX_LENGTH_FILENAME, so names that
// already fit stay the same. A higher MAX_LENGTH_FILENAME raises it.
const MAX_BYTES_FILENAME =
  process.platform === "linux" ? Math.max(255, MAX_LENGTH_FILENAME) : Infinity;

const truncateToBytes = (value, maxBytes) => {
  if (Buffer.byteLength(value) <= maxBytes) {
    return value;
  }

  let result = "";
  let bytes = 0;

  // Iterate by code point to avoid cutting a character in half
  for (const char of value) {
    bytes += Buffer.byteLength(char);
    if (bytes > maxBytes) {
      break;
    }

    result += char;
  }

  return result;
};

export const getSafeName = (
  name,
  maxLength = MAX_LENGTH_FILENAME,
  maxBytes = MAX_BYTES_FILENAME,
) => {
  // Replace periods with underscores BEFORE filenamify truncation.
  // filenamify treats periods as extension delimiters and preserves content
  // after the last period while truncating from the START, which destroys
  // dates and other important prefix content in podcast titles.
  const sanitized = name.replace(/\./g, INVALID_CHAR_REPLACE);
  // filenamify v6 normalizes to NFD internally. filenamify v7 switches back
  // to NFC, but requires a newer Node baseline, so mirror that fix here.
  const safeName = filenamify(sanitized, {
    replacement: INVALID_CHAR_REPLACE,
    maxLength,
  }).normalize("NFC");

  return truncateToBytes(safeName, maxBytes);
};

export const getSimpleFilename = (name, ext = "") => {
  const maxLength = MAX_LENGTH_FILENAME - (ext?.length ?? 0);
  const maxBytes = MAX_BYTES_FILENAME - Buffer.byteLength(ext ?? "");

  return `${getSafeName(name, maxLength, maxBytes)}${ext}`;
};

export const getItemFilename = ({
  item,
  ext,
  url,
  feed,
  template,
  width,
  customTemplateOptions = [],
  offset = 0,
}) => {
  const episodeNum = feed.items.length - item._originalIndex + offset;
  const title = item.title || "";

  const pubDateParsed = item.pubDate ? dayjs(new Date(item.pubDate)) : null;
  const releaseYear = pubDateParsed?.format("YYYY") ?? null;
  const releaseMonth = pubDateParsed?.format("MM") ?? null;
  const releaseDay = pubDateParsed?.format("DD") ?? null;
  const releaseDate = pubDateParsed?.format("YYYYMMDD") ?? null;
  const releaseTime = pubDateParsed?.format("HHmmss") ?? null;
  const releaseHour = pubDateParsed?.format("HH") ?? null;
  const releaseMinute = pubDateParsed?.format("mm") ?? null;
  const releaseSecond = pubDateParsed?.format("ss") ?? null;

  const customReplacementTuples = customTemplateOptions.map((option, i) => {
    if (!customRegexCache.has(option)) {
      customRegexCache.set(option, new RegExp(option));
    }
    const match = title.match(customRegexCache.get(option));

    return match && match[0] ? [`custom_${i}`, match[0]] : [`custom_${i}`, ""];
  });

  const templateReplacementsTuples = [
    ["title", title],
    ["release_date", releaseDate || ""],
    ["release_year", releaseYear || ""],
    ["release_month", releaseMonth || ""],
    ["release_day", releaseDay || ""],
    ["release_time", releaseTime || ""],
    ["release_hour", releaseHour || ""],
    ["release_minute", releaseMinute || ""],
    ["release_second", releaseSecond || ""],
    ["episode_num", `${episodeNum}`.padStart(width, "0")],
    ["url", url],
    ["podcast_title", feed.title || ""],
    ["podcast_link", feed.link || ""],
    ["duration", item.itunes?.duration || ""],
    ["guid", item.guid],
    ...customReplacementTuples,
  ];

  const replacementsMap = Object.fromEntries(templateReplacementsTuples);
  const templateSegments = template.trim().split(path.sep);
  const nameSegments = templateSegments.map((segment, index) => {
    const name = segment.replace(TEMPLATE_REGEX, (match, varName, filterStr) => {
      const replacement = replacementsMap[varName] || "";
      return applyFilters(replacement, filterStr);
    });

    // Only truncate non-final segments here (they don't get an extension)
    // Final segment is truncated below with the extension accounted for
    const isLastSegment = index === templateSegments.length - 1;
    return isLastSegment ? name : getSimpleFilename(name);
  });

  nameSegments[nameSegments.length - 1] = getSimpleFilename(
    nameSegments[nameSegments.length - 1],
    ext,
  );

  return nameSegments.join(path.sep);
};

export const getFolderName = ({ feed, template }) => {
  const replacementsMap = {
    podcast_title: feed.title || "",
    podcast_link: feed.link || "",
  };

  const name = template.replace(TEMPLATE_REGEX, (_, varName, filterStr) => {
    const replacement = replacementsMap[varName] || "";
    const filtered = applyFilters(replacement, filterStr);
    return getSafeName(filtered);
  });

  return name;
};
