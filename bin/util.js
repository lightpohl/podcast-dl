import fs from "fs";
import path from "path";
import rssParser from "../lib/rss-parser/parser.js";
import { logErrorAndExit, logMessage } from "./logger.js";

export const AUDIO_FORMATS = {
  m4a: { codec: "aac", ext: ".m4a", attachedPic: true },
  aac: { codec: "aac", ext: ".aac" },
  mp3: { codec: "libmp3lame", ext: ".mp3", attachedPic: true },
  opus: { codec: "libopus", ext: ".opus" },
  ogg: { codec: "libvorbis", ext: ".ogg" },
  flac: { codec: "flac", ext: ".flac" },
  wav: { codec: "pcm_s16le", ext: ".wav" },
};

export const isWin = process.platform === "win32";
export const cwd = process.cwd();
export const defaultRssParserConfig = {
  defaultRSS: 2.0,
  headers: {
    Accept: "*/*",
  },
};

/*
  Escape arguments for a shell command used with exec.
  Borrowed from shell-escape: https://github.com/xxorax/node-shell-escape/
  Additionally, @see https://www.robvanderwoude.com/escapechars.php for why
    we avoid trying to escape complex sequences in Windows.
*/
export const escapeArgForShell = (arg) => {
  let result = arg;

  if (/[^A-Za-z0-9_/:=-]/.test(result)) {
    if (process.platform === "win32") {
      // Double embedded quotes, plus any backslashes that would otherwise escape a quote
      return `"${result.replace(/(\\*)("|$)/g, (_, slashes, quote) => slashes + slashes + quote + quote)}"`;
    } else {
      result = "'" + result.replace(/'/g, "'\\''") + "'";
      result = result
        .replace(/^(?:'')+/g, "") // unduplicate single-quote at the beginning
        .replace(/\\'''/g, "\\'"); // remove non-escaped single-quote if there are enclosed between 2 escaped
    }
  }

  return result;
};

export const getTempPath = ({ outputPath, id, type, ext = ".tmp" }) => {
  return path.join(path.dirname(outputPath), `.podcast-dl-${id}.${type}${ext}`);
};

// Errors from fs.linkSync meaning the filesystem can't create hard links
// (e.g. exFAT/FAT drives, some network mounts and container volumes).
const LINK_UNSUPPORTED_CODES = new Set(["ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EPERM"]);

export const publishTempFile = ({ tempPath, outputPath, override = false }) => {
  if (override) {
    fs.renameSync(tempPath, outputPath);
    return;
  }

  // Hard-linking publishes without ever replacing an existing output (EEXIST).
  // If links aren't supported, an exclusive copy keeps that same guarantee.
  try {
    fs.linkSync(tempPath, outputPath);
  } catch (error) {
    if (!LINK_UNSUPPORTED_CODES.has(error?.code)) {
      throw error;
    }

    fs.copyFileSync(tempPath, outputPath, fs.constants.COPYFILE_EXCL);
  }

  fs.unlinkSync(tempPath);
};

export const prepareOutputPath = (outputPath) => {
  const outputPathSegments = outputPath.split(path.sep);
  outputPathSegments.pop();

  const directoryOutputPath = outputPathSegments.join(path.sep);

  if (directoryOutputPath.length) {
    fs.mkdirSync(directoryOutputPath, { recursive: true });
  }
};

export const getPublicObject = (object, exclude = []) => {
  const output = {};
  Object.keys(object).forEach((key) => {
    if (!key.startsWith("_") && !exclude.includes(key) && object[key]) {
      output[key] = object[key];
    }
  });

  return output;
};

export const getFileString = (filePath) => {
  const fullPath = path.resolve(cwd, filePath);

  if (!fs.existsSync(fullPath)) {
    return null;
  }

  const data = fs.readFileSync(fullPath, "utf8");

  if (!data) {
    return null;
  }

  return data;
};

export const getJsonFile = (filePath) => {
  const fullPath = path.resolve(cwd, filePath);

  if (!fs.existsSync(fullPath)) {
    return null;
  }

  const data = fs.readFileSync(fullPath);

  if (!data) {
    return null;
  }

  return JSON.parse(data);
};

export const getLoopControls = ({ offset, length, reverse }) => {
  if (reverse) {
    const startIndex = length - 1 - offset;
    const min = -1;
    const shouldGo = (i) => i > min;
    const decrement = (i) => i - 1;

    return {
      startIndex,
      shouldGo,
      next: decrement,
    };
  }

  const startIndex = 0 + offset;
  const max = length;
  const shouldGo = (i) => i < max;
  const increment = (i) => i + 1;

  return {
    startIndex,
    shouldGo,
    next: increment,
  };
};

export const logFeedInfo = (feed) => {
  logMessage(feed.title);
  logMessage(feed.description);
  logMessage();
};

export const normalizeUrl = (url) => (url?.startsWith("//") ? "https:" + url : url);

export const getUrlExt = (url) => {
  if (!url) {
    return "";
  }

  url = normalizeUrl(url);

  let pathname;
  try {
    ({ pathname } = new URL(url));
  } catch {
    return "";
  }

  if (!pathname) {
    return "";
  }

  const ext = path.extname(pathname).toLowerCase();
  return ext;
};

export const AUDIO_TYPES_TO_EXTS = {
  "audio/aac": ".aac",
  "audio/flac": ".flac",
  "audio/mp3": ".mp3",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/opus": ".opus",
  "audio/vorbis": ".ogg",
  "audio/wav": ".wav",
  "audio/x-m4a": ".m4a",
  "audio/x-wav": ".wav",
};

export const VIDEO_TYPES_TO_EXTS = {
  "video/3gpp": ".3gp",
  "video/3gpp2": ".3g2",
  "video/matroska": ".mkv",
  "video/mp4": ".mp4",
  "video/mp2t": ".ts",
  "video/mpeg": ".mpeg",
  "video/ogg": ".ogv",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "video/x-flv": ".flv",
  "video/x-m4v": ".m4v",
  "video/x-matroska": ".mkv",
  "video/x-ms-wmv": ".wmv",
  "video/x-msvideo": ".avi",
};

export const VIDEO_EXTS = new Set(Object.values(VIDEO_TYPES_TO_EXTS));

export const IMAGE_TYPES_TO_EXTS = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/tiff": ".tiff",
  "image/avif": ".avif",
};

export const TRANSCRIPT_TYPES_TO_EXTS = {
  "application/json": ".json",
  "application/srt": ".srt",
  "application/ttml+xml": ".ttml",
  "application/x-subrip": ".srt",
  "text/html": ".html",
  "text/plain": ".txt",
  "text/srt": ".srt",
  "text/vtt": ".vtt",
};

export const MEDIA_TYPES_TO_EXTS = {
  ...AUDIO_TYPES_TO_EXTS,
  ...VIDEO_TYPES_TO_EXTS,
};

export const MIME_TO_EXT = {
  ...MEDIA_TYPES_TO_EXTS,
  ...IMAGE_TYPES_TO_EXTS,
  ...TRANSCRIPT_TYPES_TO_EXTS,
};

const normalizeMimeType = (mime) => mime?.split(";")[0].trim().toLowerCase() || null;

export const getExtFromMime = (mime) => MIME_TO_EXT[normalizeMimeType(mime)] || null;

const MEDIA_CATEGORIES = {
  audio: "audio",
  image: "image",
  transcript: "transcript",
  video: "video",
};

const VALID_AUDIO_EXTS_SET = new Set(Object.values(AUDIO_TYPES_TO_EXTS));
const VALID_IMAGE_EXTS_SET = new Set(Object.values(IMAGE_TYPES_TO_EXTS));
const VALID_TRANSCRIPT_EXTS_SET = new Set(Object.values(TRANSCRIPT_TYPES_TO_EXTS));

const getExtCategory = (ext) => {
  if (VALID_AUDIO_EXTS_SET.has(ext)) {
    return MEDIA_CATEGORIES.audio;
  }

  if (VIDEO_EXTS.has(ext)) {
    return MEDIA_CATEGORIES.video;
  }

  if (VALID_IMAGE_EXTS_SET.has(ext)) {
    return MEDIA_CATEGORIES.image;
  }

  if (VALID_TRANSCRIPT_EXTS_SET.has(ext)) {
    return MEDIA_CATEGORIES.transcript;
  }
  return null;
};

const getMimeCategory = (mime) => {
  if (AUDIO_TYPES_TO_EXTS[mime]) {
    return MEDIA_CATEGORIES.audio;
  }

  if (VIDEO_TYPES_TO_EXTS[mime]) {
    return MEDIA_CATEGORIES.video;
  }

  if (IMAGE_TYPES_TO_EXTS[mime]) {
    return MEDIA_CATEGORIES.image;
  }

  if (TRANSCRIPT_TYPES_TO_EXTS[mime]) {
    return MEDIA_CATEGORIES.transcript;
  }

  return null;
};

export const correctExtensionFromMime = ({ outputPath, contentType, onCorrect }) => {
  const mimeType = normalizeMimeType(contentType);
  const mimeExt = mimeType ? getExtFromMime(mimeType) : null;

  if (!mimeExt) {
    return outputPath;
  }

  const currentExt = path.extname(outputPath);
  if (mimeExt === currentExt) {
    return outputPath;
  }

  const currentCategory = getExtCategory(currentExt);
  const mimeCategory = getMimeCategory(mimeType);

  if (currentCategory && mimeCategory && currentCategory !== mimeCategory) {
    return outputPath;
  }

  const basePath = currentExt ? outputPath.slice(0, -currentExt.length) : outputPath;

  onCorrect?.(currentExt || "(none)", mimeExt);

  return basePath + mimeExt;
};

export const isEpisodeMediaUrl = (url) => {
  let ext;
  try {
    ext = getUrlExt(url);
  } catch {
    return false;
  }

  if (!ext) {
    return false;
  }

  return VALID_AUDIO_EXTS_SET.has(ext) || VIDEO_EXTS.has(ext);
};

export const EPISODE_SOURCE_TYPES = {
  enclosure: "enclosure",
  link: "link",
};

export const resolveEpisodeMedia = (
  { enclosure, link },
  order = [EPISODE_SOURCE_TYPES.enclosure, EPISODE_SOURCE_TYPES.link],
) => {
  for (const source of order) {
    if (source === EPISODE_SOURCE_TYPES.link && link && isEpisodeMediaUrl(link)) {
      return { url: normalizeUrl(link), ext: getUrlExt(link) };
    }

    if (source === EPISODE_SOURCE_TYPES.enclosure && enclosure) {
      if (isEpisodeMediaUrl(enclosure.url)) {
        return {
          url: normalizeUrl(enclosure.url),
          ext: getUrlExt(enclosure.url),
        };
      }

      const enclosureExt = MEDIA_TYPES_TO_EXTS[normalizeMimeType(enclosure.type)];
      if (enclosure.url && enclosureExt) {
        return {
          url: normalizeUrl(enclosure.url),
          ext: enclosureExt,
        };
      }
    }
  }

  return { url: null, ext: null };
};

export const getImageUrl = ({ image, itunes }) => {
  if (image?.url && typeof image.url === "string") {
    return image.url;
  }

  if (image?.link && typeof image.link === "string") {
    return image.link;
  }

  if (itunes?.image && typeof itunes.image === "string") {
    return itunes.image;
  }

  return null;
};

export const TRANSCRIPT_TYPES = {
  "application/json": "application/json",
  "application/srr": "application/srr",
  "application/srt": "application/srt",
  "application/x-subrip": "application/x-subrip",
  "text/html": "text/html",
  "text/plain": "text/plain",
  "text/vtt": "text/vtt",
};

// @see https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md#transcript
export const getTranscript = (item, transcriptTypes = []) => {
  if (!item.podcastTranscripts?.length) {
    return null;
  }

  for (const transcriptType of transcriptTypes) {
    const matchingTranscriptType = item.podcastTranscripts.find(
      (transcript) => !!transcript?.["$"]?.url && transcript?.["$"]?.type === transcriptType,
    );

    if (matchingTranscriptType) {
      const { url, type } = matchingTranscriptType["$"];
      return { url, type };
    }
  }

  return null;
};

// @see https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md#chapters
export const getChaptersUrl = (item) => item.podcastChapters?.["$"]?.url || null;

export const getFileFeed = async (filePath, parserConfig) => {
  const config = parserConfig ? getJsonFile(parserConfig) : defaultRssParserConfig;
  const rssString = getFileString(filePath);

  if (parserConfig && !config) {
    logErrorAndExit(`Unable to load parser config: ${parserConfig}`);
  }

  const parser = new rssParser(config);

  let feed;
  try {
    feed = await parser.parseString(rssString);
  } catch (err) {
    logErrorAndExit("Unable to parse local RSS file", err);
  }

  return feed;
};

const getFeedParser = ({ parserConfig, userAgent }) => {
  const config = parserConfig ? getJsonFile(parserConfig) : defaultRssParserConfig;

  if (!config) {
    logErrorAndExit(`Unable to load parser config: ${parserConfig}`);
  }

  if (!userAgent) {
    return new rssParser(config);
  }

  // An explicit --user-agent wins over one from the parser config, whatever its casing
  const headers = Object.entries(config.headers || {}).filter(
    ([name]) => name.toLowerCase() !== "user-agent",
  );

  return new rssParser({
    ...config,
    headers: { ...Object.fromEntries(headers), "User-Agent": userAgent },
  });
};

const getItemId = ({ guid, enclosure, title, pubDate }) => {
  if (guid && typeof guid === "string") {
    return guid;
  }

  return enclosure?.url || JSON.stringify([title, pubDate]);
};

/*
  Appends the items from every rel="next" page to the feed.
  Items can repeat across pages when an episode is published mid-crawl, so any
  already seen on an earlier page are dropped. The crawl stops at a page that was
  already visited or adds nothing new, as some hosts never stop linking to a next page.
  @see https://www.rfc-editor.org/rfc/rfc5005#section-3
*/
const appendNextPages = async ({ feed, href, parser }) => {
  const visited = new Set([href]);
  const seenIds = new Set(feed.items.map(getItemId));
  let page = feed;
  let pageHref = href;

  while (page.paginationLinks?.next) {
    pageHref = new URL(page.paginationLinks.next, pageHref).href;
    if (visited.has(pageHref)) {
      return;
    }

    visited.add(pageHref);

    try {
      page = await parser.parseURL(pageHref);
    } catch (error) {
      throw new Error(`Failed on page ${pageHref}: ${error.message}`, { cause: error });
    }

    const newItems = page.items.filter((item) => !seenIds.has(getItemId(item)));
    if (!newItems.length) {
      return;
    }

    newItems.forEach((item) => {
      seenIds.add(getItemId(item));
      feed.items.push(item);
    });
  }
};

export const getUrlFeed = async (url, { parserConfig, userAgent, followPages = false } = {}) => {
  url = normalizeUrl(url) ?? url;

  const parser = getFeedParser({ parserConfig, userAgent });
  const { href } = new URL(url);

  let feed;
  try {
    feed = await parser.parseURL(href);

    if (followPages) {
      await appendNextPages({ feed, href, parser });
    }
  } catch (err) {
    logErrorAndExit("Unable to parse RSS URL", err);
  }

  return feed;
};
