import dayjs from "dayjs";
import path from "path";
import { getArchive, getArchiveFilename, getArchiveKeys } from "./archive.js";
import { getItemFilename } from "./naming.js";
import {
  resolveEpisodeMedia,
  getChaptersUrl,
  getExtFromMime,
  getImageUrl,
  getLoopControls,
  getTranscript,
  escapeArgForShell,
  getUrlExt,
  normalizeUrl,
} from "./util.js";

export const ITEM_LIST_FORMATS = ["table", "json"];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/*
  CLI filter args that select just this item in getItemsToDownload.
  --offset starts the scan at the item, and the anchored title regex skips
  past anything else, so the item is still found if newer episodes were
  published since (which shifts indexes when not using --reverse).
  Untitled items bypass --episode-regex, so they fall back to the offset alone.
*/
export const getItemFilterArgs = ({ item, feed, reverse }) => {
  const offset = reverse ? feed.items.length - 1 - item._originalIndex : item._originalIndex;
  const args = ["--offset", `${offset}`, "--limit", "1"];

  if (item.title) {
    args.push("--episode-regex", escapeArgForShell(`^${escapeRegex(item.title)}$`));
  }

  return args.join(" ");
};

export const getItemsToDownload = ({
  archive,
  archivePrefix,
  embedMetadataFlag,
  basePath,
  feed,
  limit,
  offset,
  reverse,
  before,
  after,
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
}) => {
  const { startIndex, shouldGo, next } = getLoopControls({
    offset,
    reverse,
    length: feed.items.length,
  });

  let i = startIndex;
  const items = [];

  const savedArchive = archive ? getArchive(archive) : [];
  const includeRegex = episodeRegex ? new RegExp(episodeRegex) : null;
  const excludeRegex = episodeRegexExclude ? new RegExp(episodeRegexExclude) : null;

  while (shouldGo(i)) {
    const { title, pubDate, itunes, guid } = feed.items[i];
    const actualSeasonNum = itunes?.season ? parseInt(itunes.season) : null;
    const pubDateDay = dayjs(new Date(pubDate));
    let isValid = true;

    if (includeRegex && title && !includeRegex.test(title)) {
      isValid = false;
    }

    if (excludeRegex && title && excludeRegex.test(title)) {
      isValid = false;
    }

    if (before) {
      const beforeDateDay = dayjs(new Date(before));
      if (!pubDateDay.isSame(beforeDateDay, "day") && !pubDateDay.isBefore(beforeDateDay, "day")) {
        isValid = false;
      }
    }

    if (after) {
      const afterDateDay = dayjs(new Date(after));
      if (!pubDateDay.isSame(afterDateDay, "day") && !pubDateDay.isAfter(afterDateDay, "day")) {
        isValid = false;
      }
    }

    if (season !== undefined && season != actualSeasonNum) {
      isValid = false;
    }

    const { url: episodeMediaUrl, ext: mediaFileExt } = resolveEpisodeMedia(
      feed.items[i],
      episodeSourceOrder,
    );

    const archiveKeys = getArchiveKeys({
      prefix: archivePrefix,
      name: getArchiveFilename({
        pubDate,
        name: title,
        ext: mediaFileExt,
      }),
      guid,
    });

    if (archiveKeys.some((archiveKey) => savedArchive.includes(archiveKey))) {
      isValid = false;
    }

    if (isValid) {
      const item = feed.items[i];
      item._originalIndex = i;
      item.seasonNum = actualSeasonNum;
      item._archiveKeys = archiveKeys;

      if (includeEpisodeImages || embedMetadataFlag) {
        const episodeImageUrl = normalizeUrl(getImageUrl(item));

        if (episodeImageUrl) {
          // Extensionless URLs get a placeholder extension so the image can't share
          // the transcript's planned path; download() corrects it from the MIME type.
          const episodeImageFileExt = getUrlExt(episodeImageUrl) || ".image";
          const episodeImageArchiveKeys = getArchiveKeys({
            prefix: archivePrefix,
            name: getArchiveFilename({
              pubDate,
              name: title,
              ext: episodeImageFileExt,
            }),
            guid: guid ? `${guid}-image` : null,
          });

          const episodeImageName = getItemFilename({
            item,
            feed,
            url: episodeMediaUrl,
            ext: episodeImageFileExt,
            template: episodeTemplate,
            customTemplateOptions: episodeCustomTemplateOptions,
            width: episodeDigits,
            offset: episodeNumOffset,
            basePath,
          });

          const outputImagePath = path.resolve(basePath, episodeImageName);
          item._episodeImage = {
            url: episodeImageUrl,
            outputPath: outputImagePath,
            archiveKeys: episodeImageArchiveKeys,
          };
        }
      }

      if (includeEpisodeTranscripts) {
        const episodeTranscript = getTranscript(item, episodeTranscriptTypes);
        const episodeTranscriptUrl = normalizeUrl(episodeTranscript?.url);

        if (episodeTranscriptUrl) {
          const episodeTranscriptFileExt =
            getUrlExt(episodeTranscriptUrl) ||
            getExtFromMime(episodeTranscript.type) ||
            ".transcript";
          const episodeTranscriptArchiveKeys = getArchiveKeys({
            prefix: archivePrefix,
            name: getArchiveFilename({
              pubDate,
              name: title,
              ext: episodeTranscriptFileExt,
            }),
            guid: guid ? `${guid}-transcript` : null,
          });

          const episodeTranscriptName = getItemFilename({
            item,
            feed,
            url: episodeMediaUrl,
            ext: episodeTranscriptFileExt,
            template: episodeTemplate,
            customTemplateOptions: episodeCustomTemplateOptions,
            width: episodeDigits,
            offset: episodeNumOffset,
            basePath,
          });

          const outputTranscriptPath = path.resolve(basePath, episodeTranscriptName);

          item._episodeTranscript = {
            url: episodeTranscriptUrl,
            outputPath: outputTranscriptPath,
            archiveKeys: episodeTranscriptArchiveKeys,
          };
        }
      }

      if (includeEpisodeChapters) {
        const episodeChaptersUrl = normalizeUrl(getChaptersUrl(item));

        if (episodeChaptersUrl) {
          // Chapters are always JSON. The fixed extension keeps them from sharing
          // a path with JSON transcripts.
          const episodeChaptersFileExt = ".chapters.json";
          const episodeChaptersArchiveKeys = getArchiveKeys({
            prefix: archivePrefix,
            name: getArchiveFilename({
              pubDate,
              name: title,
              ext: episodeChaptersFileExt,
            }),
            guid: guid ? `${guid}-chapters` : null,
          });

          const episodeChaptersName = getItemFilename({
            item,
            feed,
            url: episodeMediaUrl,
            ext: episodeChaptersFileExt,
            template: episodeTemplate,
            customTemplateOptions: episodeCustomTemplateOptions,
            width: episodeDigits,
            offset: episodeNumOffset,
            basePath,
          });

          item._episodeChapters = {
            url: episodeChaptersUrl,
            outputPath: path.resolve(basePath, episodeChaptersName),
            archiveKeys: episodeChaptersArchiveKeys,
          };
        }
      }

      items.push(item);
    }

    i = next(i);
  }

  return limit ? items.slice(0, limit) : items;
};

export const logItemsList = ({
  type,
  feed,
  limit,
  offset,
  reverse,
  before,
  after,
  episodeRegex,
  episodeRegexExclude,
  season,
}) => {
  const isJson = type === "json";
  const items = feed?.items?.length
    ? getItemsToDownload({
        feed,
        limit,
        offset,
        reverse,
        before,
        after,
        episodeRegex,
        episodeRegexExclude,
        season,
      })
    : [];

  const output = items.map((item) => {
    const data = {
      seasonNum: item.seasonNum,
      episodeNum: feed.items.length - item._originalIndex,
      title: item.title,
      pubDate: item.pubDate,
    };

    return data;
  });

  if (isJson) {
    // oxlint-disable-next-line no-console
    console.log(JSON.stringify(output));
    return;
  }

  // oxlint-disable-next-line no-console
  console.table(output);
};
