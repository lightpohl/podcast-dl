import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = path.resolve("podcasts");

// Make the filesystem check behave the same on every machine running the tests
const loadWithFilesystem = async (type) => {
  vi.resetModules();
  vi.spyOn(fs, "lstatSync").mockImplementation(() => {
    throw Object.assign(new Error(), { code: type === "bytes" ? "ENAMETOOLONG" : "ENOENT" });
  });

  return { ...(await import("./name-limit.js")), ...(await import("./naming.js")) };
};

beforeEach(() => {
  delete process.env.MAX_LENGTH_FILENAME;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getSimpleFilename", () => {
  it("shortens names to 255 bytes where bytes are counted", async () => {
    const { getSimpleFilename } = await loadWithFilesystem("bytes");

    const wide = getSimpleFilename("夏".repeat(90), ".mp3", DIR);
    expect(wide).toMatch(/^夏{80}-[0-9a-f]{8}\.mp3$/);

    const emoji = getSimpleFilename(`a${"😀".repeat(90)}`, ".mp3", DIR);
    expect(emoji).toMatch(/^a(😀){60}-[0-9a-f]{8}\.mp3$/u);
    expect(Buffer.byteLength(emoji)).toBeLessThanOrEqual(255);
  });

  it("keeps names that already fit, or only exceed the character limit", async () => {
    const { getSimpleFilename } = await loadWithFilesystem("bytes");

    expect(getSimpleFilename("夏".repeat(83), ".mp3", DIR)).toBe(`${"夏".repeat(83)}.mp3`);
    expect(getSimpleFilename("a".repeat(300), ".mp3", DIR)).toBe(`${"a".repeat(251)}.mp3`);
  });

  it("keeps long names where characters are counted", async () => {
    const { getSimpleFilename } = await loadWithFilesystem("characters");

    expect(getSimpleFilename("夏".repeat(300), ".mp3", DIR)).toBe(`${"夏".repeat(251)}.mp3`);
  });

  it.each([90, 300])("keeps titles of %i characters apart by their ending", async (length) => {
    const { getSimpleFilename } = await loadWithFilesystem("bytes");
    const title = "夏".repeat(length);

    const first = getSimpleFilename(`${title}上`, ".mp3", DIR);
    expect(first).not.toBe(getSimpleFilename(`${title}下`, ".mp3", DIR));
    expect(first).toBe(getSimpleFilename(`${title}上`, ".mp3", DIR));
  });
});

describe("getItemFilename", () => {
  it("shortens every segment of a nested template", async () => {
    const { getItemFilename } = await loadWithFilesystem("bytes");

    const result = getItemFilename({
      item: { _originalIndex: 0, title: "夏".repeat(90) },
      ext: ".meta.json",
      url: "https://example.com/audio.mp3",
      feed: { title: "冬".repeat(90), items: [null] },
      template: path.join("{{podcast_title}}", "{{title}}"),
      width: 1,
      basePath: DIR,
    });

    const [folder, file] = result.split(path.sep);
    expect(folder).toMatch(/^冬{82}-[0-9a-f]{8}$/);
    expect(file).toMatch(/^夏{78}-[0-9a-f]{8}\.meta\.json$/);
  });
});

describe("getFolderName", () => {
  it("shortens podcast folders", async () => {
    const { getFolderName } = await loadWithFilesystem("bytes");

    expect(
      getFolderName({ feed: { title: "夏".repeat(90) }, template: "./{{podcast_title}}" }),
    ).toMatch(/^\.\/夏{82}-[0-9a-f]{8}$/);
  });
});

describe("replaceExtension", () => {
  it("replaces or adds an extension", async () => {
    const { replaceExtension } = await loadWithFilesystem("bytes");

    expect(replaceExtension("/a.b/episode.mp3", ".flac")).toBe("/a.b/episode.flac");
    expect(replaceExtension("/a.b/episode", ".flac")).toBe("/a.b/episode.flac");
  });

  it.each([
    ["bytes", `${"ж".repeat(125)}a`, /^ж{120}-[0-9a-f]{8}\.flac$/],
    ["characters", "ж".repeat(251), /^ж{241}-[0-9a-f]{8}\.flac$/],
    ["characters", `${"ж".repeat(125)}a`, /^ж{125}a\.flac$/],
  ])("only shortens names that no longer fit when counting %s", async (type, name, expected) => {
    const { replaceExtension } = await loadWithFilesystem(type);

    const result = replaceExtension(path.join(DIR, `${name}.mp3`), ".flac");
    expect(path.dirname(result)).toBe(DIR);
    expect(path.basename(result)).toMatch(expected);
  });
});
