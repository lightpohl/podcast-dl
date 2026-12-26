#!/usr/bin/env node

import { program } from "commander";
import fs from "fs";
import { bootstrap as bootstrapProxy } from "global-agent";
import _path from "path";
import pluralize from "pluralize";
import { getArchiveKey } from "./archive.js";
import { download, downloadItemsAsync } from "./async.js";
import { setupCommander } from "./commander.js";
import { getItemsToDownload, logItemsList } from "./items.js";
import { ERROR_STATUSES, LOG_LEVELS, logError, logErrorAndExit, logMessage } from "./logger.js";
import { writeFeedMeta } from "./meta.js";
import { getFolderName, getSimpleFilename } from "./naming.js";
import {
  cwd,
  getFileFeed,
  getImageUrl,
  getUrlExt,
  getUrlFeed,
  logFeedInfo,
  normalizeUrl,
} from "./util.js";

const opts = setupCommander(program);

const {
  after,
  alwaysPostprocess,
  attempts,
  audioFormat,
  before,
  episodeDigits,
  episodeNumOffset,
  episodeRegex,
  episodeRegexExclude,
  episodeSourceOrder,
  episodeTemplate,
  episodeCustomTemplateOptions,
  episodeTranscriptTypes,
  exec,
  file,
  followPages,
  includeEpisodeChapters,
  includeEpisodeImages,
  includeEpisodeMeta,
  includeEpisodeTranscripts,
  includeMeta,
  info,
  limit,
  list,
  mono,
  offset,
  outDir,
  override,
  parserConfig,
  proxy,
  reverse,
  threads,
  url,
  userAgent,
  embedMetadata,
  addMp3Metadata,
  adjustBitrate: bitrate,
  season,
  trustExt,
} = opts;

const embedMetadataFlag = embedMetadata || addMp3Metadata;

let { archive } = opts;

const main = async () => {
  if (!url && !file) {
    logErrorAndExit("No URL or file location provided");
  }

  if (url && file) {
    logErrorAndExit("Must not use URL and file location");
  }

  if (followPages && !url) {
    logErrorAndExit("--follow-pages requires --url");
  }

  if (proxy) {
    bootstrapProxy();
  }

  const feed = url
    ? await getUrlFeed(url, { parserConfig, userAgent, followPages })
    : await getFileFeed(file, parserConfig);

  const archivePrefix = (() => {
    if (feed.feedUrl || url) {
      const raw = feed.feedUrl || url;
      const { hostname, pathname } = new URL(normalizeUrl(raw) ?? raw);
      return `${hostname}${pathname}`;
    }

    return feed.title || file;
  })();

  const basePath = _path.resolve(cwd, getFolderName({ feed, template: outDir }));

  if (info) {
    logFeedInfo(feed);
  }

  if (list) {
    const listFormat = typeof list === "boolean" ? "table" : list;
    logItemsList({
      type: listFormat,
      feed,
      limit,
      offset,
      reverse,
      after,
      before,
      episodeRegex,
      episodeRegexExclude,
      season,
    });
  }

  if (info || list) {
    process.exit(0);
  }

  logFeedInfo(feed);

  if (url && !followPages && feed.paginationLinks?.next) {
    logMessage(
      "This feed has more pages. Use --follow-pages to include their episodes.\n",
      LOG_LEVELS.important,
    );
  }

  if (!fs.existsSync(basePath)) {
    logMessage(`${basePath} does not exist. Creating...`, LOG_LEVELS.important);
    fs.mkdirSync(basePath, { recursive: true });
  }

  if (archive) {
    archive = typeof archive === "boolean" ? "./{{podcast_title}}/archive.json" : archive;
    archive = getFolderName({ feed, template: archive });
  }

  if (includeMeta) {
    const podcastImageUrl = normalizeUrl(getImageUrl(feed));

    if (podcastImageUrl) {
      const podcastImageFileExt = getUrlExt(podcastImageUrl);
      const outputImagePath = _path.resolve(
        basePath,
        getSimpleFilename(feed.title || "image", podcastImageFileExt),
      );

      try {
        logMessage("\nDownloading podcast image...");
        await download({
          archive,
          override,
          trustExt,
          userAgent,
          marker: podcastImageUrl,
          archiveKeys: [
            getArchiveKey({
              prefix: archivePrefix,
              name: `${feed.title || "image"}${podcastImageFileExt}`,
            }),
          ],
          outputPath: outputImagePath,
          url: podcastImageUrl,
          maxAttempts: attempts,
        });
      } catch (error) {
        logError("Unable to download podcast image", error);
      }
    }

    const outputMetaPath = _path.resolve(
      basePath,
      getSimpleFilename(feed.title ? feed.title : "meta", feed.title ? ".meta.json" : ".json"),
    );

    try {
      logMessage("\nSaving podcast metadata...");
      writeFeedMeta({
        archive,
        override,
        feed,
        key: getArchiveKey({
          prefix: archivePrefix,
          name: `${feed.title ? `${feed.title}.meta` : "meta"}.json`,
        }),
        outputPath: outputMetaPath,
      });
    } catch (error) {
      logError("Unable to save podcast metadata", error);
    }
  }

  if (!feed.items || feed.items.length === 0) {
    logMessage("No episodes found to download");
    return;
  }

  if (offset >= feed.items.length) {
    logMessage("--offset too large. No episodes to download.");
    return;
  }

  const targetItems = getItemsToDownload({
    archive,
    archivePrefix,
    embedMetadataFlag,
    basePath,
    feed,
    limit,
    offset,
    reverse,
    after,
    before,
    episodeDigits,
    episodeNumOffset,
    episodeRegex,
    episodeRegexExclude,
    episodeSourceOrder,
    episodeTemplate,
    episodeCustomTemplateOptions,
    includeEpisodeChapters,
    includeEpisodeImages,
    includeEpisodeTranscripts,
    episodeTranscriptTypes,
    season,
  });

  if (!targetItems.length) {
    logMessage("No episodes found with provided criteria to download");
    return;
  }

  logMessage(`\nStarting download of ${pluralize("episode", targetItems.length, true)}\n`);

  const { numEpisodesDownloaded, hasErrors } = await downloadItemsAsync({
    archive,
    archivePrefix,
    attempts,
    audioFormat,
    basePath,
    bitrate,
    embedMetadataFlag,
    episodeTemplate,
    episodeCustomTemplateOptions,
    episodeDigits,
    episodeNumOffset,
    episodeSourceOrder,
    exec,
    feed,
    includeEpisodeImages,
    includeEpisodeMeta,
    mono,
    override,
    alwaysPostprocess,
    reverse,
    targetItems,
    threads,
    trustExt,
    userAgent,
  });

  if (hasErrors && numEpisodesDownloaded !== targetItems.length) {
    logMessage(
      `\n${numEpisodesDownloaded} of ${pluralize(
        "episode",
        targetItems.length,
        true,
      )} downloaded\n`,
    );
  } else if (numEpisodesDownloaded > 0) {
    logMessage(`\nSuccessfully downloaded ${pluralize("episode", numEpisodesDownloaded, true)}\n`);
  }

  if (hasErrors) {
    process.exit(ERROR_STATUSES.completedWithErrors);
  }
};

main();
