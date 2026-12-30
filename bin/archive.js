import dayjs from "dayjs";
import fs from "fs";
import path from "path";
import { cwd, getJsonFile, normalizeUrl } from "./util.js";

const archiveCache = new Map();

const getArchiveData = (archivePath) => {
  if (!archiveCache.has(archivePath)) {
    const content = getJsonFile(archivePath);
    archiveCache.set(archivePath, {
      entries: new Set(content || []),
      dirty: false,
    });
  }

  return archiveCache.get(archivePath);
};

const parseUrl = (url, base) => {
  if (!url) {
    return null;
  }

  try {
    return new URL(url, base);
  } catch {
    return null;
  }
};

export const getArchivePrefix = ({ feed, url, file }) => {
  const feedUrl = normalizeUrl(feed.feedUrl);
  const requestUrl = normalizeUrl(url);

  // Feeds can link to themselves with a relative or malformed URL. Only resolve the
  // link when it can't be parsed as is, so that existing archive keys don't change.
  const parsedUrl = parseUrl(feedUrl) || parseUrl(feedUrl, requestUrl) || parseUrl(requestUrl);

  return parsedUrl ? `${parsedUrl.hostname}${parsedUrl.pathname}` : feed.title || file;
};

export const getArchiveKey = ({ prefix, name }) => {
  return `${prefix}-${name}`;
};

export const getArchiveKeys = ({ prefix, name, guid }) => {
  const legacyKey = name ? getArchiveKey({ prefix, name }) : null;
  const guidKey = guid ? getArchiveKey({ prefix, name: guid }) : null;
  return [legacyKey, guidKey].filter(Boolean);
};

export const getArchive = (archive) => {
  const { entries } = getArchiveData(archive);
  return [...entries];
};

export const writeToArchive = ({ archiveKeys, archive }) => {
  const data = getArchiveData(archive);

  archiveKeys.forEach((archiveKey) => {
    if (!data.entries.has(archiveKey)) {
      data.entries.add(archiveKey);
      data.dirty = true;
    }
  });

  if (data.dirty) {
    const archivePath = path.resolve(cwd, archive);
    fs.mkdirSync(path.dirname(archivePath), { recursive: true });
    fs.writeFileSync(archivePath, JSON.stringify([...data.entries], null, 4));
    data.dirty = false;
  }
};

export const getIsInArchive = ({ archiveKeys, archive }) => {
  const { entries } = getArchiveData(archive);
  return archiveKeys.some((archiveKey) => entries.has(archiveKey));
};

export const getArchiveFilename = ({ pubDate, name, ext }) => {
  const formattedPubDate = pubDate ? dayjs(new Date(pubDate)).format("YYYYMMDD") : null;

  const baseName = formattedPubDate ? `${formattedPubDate}-${name}` : name;

  return `${baseName}${ext}`;
};
