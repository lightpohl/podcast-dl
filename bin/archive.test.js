import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { getArchivePrefix, writeToArchive } from "./archive.js";

const testDirectories = [];

afterEach(() => {
  testDirectories.forEach((directory) => {
    fs.rmSync(directory, { recursive: true, force: true });
  });
  testDirectories.length = 0;
});

describe("writeToArchive", () => {
  it("creates missing parent directories for a custom archive path", () => {
    const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-archive-"));
    const archivePath = path.join(testDirectory, "nested", "state", "archive.json");
    testDirectories.push(testDirectory);

    writeToArchive({ archive: archivePath, archiveKeys: ["episode-key"] });

    expect(JSON.parse(fs.readFileSync(archivePath, "utf8"))).toEqual(["episode-key"]);
  });
});

describe("getArchivePrefix", () => {
  const url = "https://example.com/shows/feed.xml?key=1";

  it.each([
    ["https://feeds.example.org/show?format=xml", "feeds.example.org/show"],
    ["//feeds.example.org/show", "feeds.example.org/show"],
    ["https:/feeds.example.org/show", "feeds.example.org/show"],
    [undefined, "example.com/shows/feed.xml"],
    ["", "example.com/shows/feed.xml"],
  ])("keeps the existing prefix for the feed link %j", (feedUrl, expected) => {
    expect(getArchivePrefix({ feed: { feedUrl }, url })).toBe(expected);
  });

  it.each([
    ["/rss.xml", "example.com/rss.xml"],
    ["rss.xml", "example.com/shows/rss.xml"],
    ["https://%20", "example.com/shows/feed.xml"],
  ])("handles the relative or malformed feed link %j", (feedUrl, expected) => {
    expect(getArchivePrefix({ feed: { feedUrl }, url })).toBe(expected);
  });

  it("uses the title, then the file path, when a local feed has no absolute link", () => {
    const file = "./feed.xml";

    expect(getArchivePrefix({ feed: { feedUrl: "/rss.xml", title: "Show" }, file })).toBe("Show");
    expect(getArchivePrefix({ feed: { feedUrl: "/rss.xml" }, file })).toBe(file);
  });
});
