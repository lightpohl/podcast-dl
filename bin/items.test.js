import { execFileSync } from "child_process";
import path from "path";
import { describe, expect, it } from "vitest";
import { getItemFilterArgs, getItemsToDownload } from "./items.js";

const makeItem = (title) => ({
  title,
  enclosure: {
    type: "audio/mpeg",
    url: `https://example.com/${encodeURIComponent(title || "untitled")}.mp3`,
  },
});

// Parse the args the way a POSIX shell would, then apply them as CLI options
const selectWithArgs = (feed, args, { reverse = false } = {}) => {
  const [, offset, , limit, , episodeRegex] = execFileSync("sh", ["-c", `printf '%s\\0' ${args}`])
    .toString()
    .split("\0");

  return getItemsToDownload({
    feed,
    offset: Number(offset),
    limit: Number(limit),
    episodeRegex: episodeRegex || undefined,
    reverse,
  });
};

describe("getItemsToDownload", () => {
  it("applies custom template options to transcript filenames", () => {
    const item = {
      title: "Episode S01E02",
      enclosure: {
        type: "audio/mpeg",
        url: "https://example.com/episode.mp3",
      },
      podcastTranscripts: [
        {
          $: {
            type: "text/vtt",
            url: "https://example.com/transcript.vtt",
          },
        },
      ],
    };
    const feed = { items: [item], title: "Example Podcast" };

    const [result] = getItemsToDownload({
      archivePrefix: "example",
      basePath: "/downloads",
      episodeCustomTemplateOptions: ["S\\d+E\\d+"],
      episodeDigits: 1,
      episodeNumOffset: 0,
      episodeTemplate: "{{custom_0}}-{{title}}",
      episodeTranscriptTypes: ["text/vtt"],
      feed,
      includeEpisodeTranscripts: true,
      offset: 0,
    });

    expect(result._episodeTranscript.outputPath).toBe(
      path.resolve("/downloads", "S01E02-Episode S01E02.vtt"),
    );
  });

  const getArtifactFilenames = ({ imageUrl, transcriptType, transcriptUrl }) => {
    const item = {
      title: "Episode",
      enclosure: { type: "audio/mpeg", url: "https://example.com/episode.mp3" },
      image: imageUrl ? { url: imageUrl } : undefined,
      podcastTranscripts: transcriptUrl
        ? [{ $: { type: transcriptType, url: transcriptUrl } }]
        : undefined,
    };
    const [result] = getItemsToDownload({
      archivePrefix: "example",
      basePath: "/downloads",
      episodeDigits: 1,
      episodeNumOffset: 0,
      episodeTemplate: "{{title}}",
      episodeTranscriptTypes: [transcriptType],
      feed: { items: [item], title: "Example Podcast" },
      includeEpisodeImages: Boolean(imageUrl),
      includeEpisodeTranscripts: Boolean(transcriptUrl),
      offset: 0,
    });

    return {
      image: result._episodeImage && path.basename(result._episodeImage.outputPath),
      transcript: result._episodeTranscript && path.basename(result._episodeTranscript.outputPath),
    };
  };

  it.each([
    ["https://example.com/image.jpg", "Episode.jpg"],
    ["https://example.com/resize/300/?url=image.png", "Episode.image"],
  ])("plans image URL %s as %s", (imageUrl, expected) => {
    expect(getArtifactFilenames({ imageUrl }).image).toBe(expected);
  });

  it.each([
    ["text/vtt", "https://example.com/transcript.vtt", "Episode.vtt"],
    ["text/plain", "https://example.com/transcript.vtt", "Episode.vtt"],
    ["text/html", "https://example.com/transcripts/abc", "Episode.html"],
    ["text/plain", "https://example.com/transcripts/abc", "Episode.txt"],
    ["application/x-unknown", "https://example.com/transcripts/abc", "Episode.transcript"],
  ])("plans a %s transcript at %s as %s", (transcriptType, transcriptUrl, expected) => {
    expect(getArtifactFilenames({ transcriptType, transcriptUrl }).transcript).toBe(expected);
  });

  it("plans extensionless image and transcript URLs at different paths", () => {
    const { image, transcript } = getArtifactFilenames({
      imageUrl: "https://example.com/images/abc",
      transcriptType: "application/x-unknown",
      transcriptUrl: "https://example.com/transcripts/abc",
    });

    expect(image).not.toBe(transcript);
  });

  it("keeps every episode when one has relative image and transcript URLs", () => {
    const feed = {
      items: [
        makeItem("Good"),
        {
          ...makeItem("Bad"),
          image: { url: "/cover.jpg" },
          podcastTranscripts: [{ $: { type: "text/vtt", url: "/transcript.vtt" } }],
        },
      ],
    };

    const items = getItemsToDownload({
      basePath: "/downloads",
      episodeTemplate: "{{title}}",
      episodeTranscriptTypes: ["text/vtt"],
      feed,
      includeEpisodeImages: true,
      includeEpisodeTranscripts: true,
      offset: 0,
    });

    expect(items.map((item) => item.title)).toEqual(["Good", "Bad"]);
  });

  it.each([
    [undefined, ["Season 1", "No season", "Season 0"]],
    [1, ["Season 1"]],
    [0, ["Season 0"]],
  ])("filters by season %s", (season, expected) => {
    const feed = {
      items: [
        { ...makeItem("Season 1"), itunes: { season: "1" } },
        makeItem("No season"),
        { ...makeItem("Season 0"), itunes: { season: "0" } },
      ],
    };

    const items = getItemsToDownload({ feed, offset: 0, season });

    expect(items.map((item) => item.title)).toEqual(expected);
  });
});

describe.skipIf(process.platform === "win32")("getItemFilterArgs", () => {
  const titles = ["Newest", "Q&A: What's $NEXT? (part 2) [live]", "Oldest"];

  it.each([false, true])("selects only the target episode (reverse: %s)", (reverse) => {
    const feed = { items: titles.map(makeItem) };
    const [target] = getItemsToDownload({ feed, offset: 0, reverse }).filter(
      (item) => item.title === titles[1],
    );

    const args = getItemFilterArgs({ item: target, feed, reverse });
    const selected = selectWithArgs(feed, args, { reverse });

    expect(selected.map((item) => item.title)).toEqual([titles[1]]);
  });

  it("still selects the episode after newer episodes are published", () => {
    const feed = { items: titles.map(makeItem) };
    const [target] = getItemsToDownload({ feed, offset: 1, limit: 1 });
    const args = getItemFilterArgs({ item: target, feed, reverse: false });

    const updatedFeed = {
      items: [makeItem("Brand New"), makeItem("Also New"), ...titles.map(makeItem)],
    };

    expect(selectWithArgs(updatedFeed, args).map((item) => item.title)).toEqual([titles[1]]);
  });

  it("falls back to the offset alone for untitled episodes", () => {
    const feed = { items: [makeItem("Newest"), makeItem(undefined)] };
    const [target] = getItemsToDownload({ feed, offset: 1, limit: 1 });

    expect(getItemFilterArgs({ item: target, feed, reverse: false })).toBe("--offset 1 --limit 1");
  });
});
