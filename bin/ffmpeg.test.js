import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let testDirectory;
let ffmpegOutputPath;

const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP_HEADER = Buffer.from("RIFF\0\0\0\0WEBP");

const loadRunFfmpeg = async ({ reject = false } = {}) => {
  vi.resetModules();

  const spawnWithPromise = vi.fn(async (_command, args) => {
    ffmpegOutputPath = args.at(-1);
    fs.writeFileSync(ffmpegOutputPath, "converted audio");
    if (reject) {
      throw new Error("ffmpeg failed");
    }
  });

  vi.doMock("./spawn.js", () => ({ spawnWithPromise }));

  const { runFfmpeg } = await import("./ffmpeg.js");
  return { runFfmpeg, spawnWithPromise };
};

const createFeedAndItem = () => ({
  feed: {
    title: "Example Podcast",
    items: [{}, {}],
  },
  item: {
    title: "An Episode",
    author: "A Host",
    pubDate: "2026-08-08T12:00:00.000Z",
  },
});

beforeEach(() => {
  testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-ffmpeg-"));
});

afterEach(() => {
  fs.rmSync(testDirectory, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.resetModules();
});

describe("runFfmpeg", () => {
  it("converts to the requested format using a temporary output", async () => {
    const sourcePath = path.join(testDirectory, "episode.wav");
    const finalPath = path.join(testDirectory, "episode.mp3");
    fs.writeFileSync(sourcePath, "source audio");
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    const result = await runFfmpeg({
      audioFormat: "mp3",
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    expect(path.dirname(ffmpegOutputPath)).toBe(testDirectory);
    expect(path.basename(ffmpegOutputPath)).toMatch(/^\.podcast-dl-[\da-f-]+\.ffmpeg\.mp3$/);
    expect(spawnWithPromise).toHaveBeenCalledOnce();
    expect(spawnWithPromise).toHaveBeenCalledWith(
      "ffmpeg",
      [
        "-nostdin",
        "-y",
        "-loglevel",
        "quiet",
        "-i",
        sourcePath,
        "-c:a",
        "libmp3lame",
        "-map",
        "0:a",
        ffmpegOutputPath,
      ],
      { stdio: "ignore" },
    );
    expect(fs.existsSync(sourcePath)).toBe(false);
    expect(fs.readFileSync(finalPath, "utf8")).toBe("converted audio");
    expect(fs.existsSync(ffmpegOutputPath)).toBe(false);
    expect(result).toBe(finalPath);
  });

  it("includes metadata and attached artwork in the ffmpeg command", async () => {
    const sourcePath = path.join(testDirectory, "episode.mp3");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source audio");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    item.contentSnippet = "It's $5 & worth it";
    item.itunes = { subtitle: "A subtitle (with punctuation)" };
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).toContain(imagePath);
    expect(args).toContain("copy");
    expect(args).toContain("attached_pic");
    expect(args).toContain("album=Example Podcast");
    expect(args).toContain("title=An Episode");
    expect(args).toContain("comment=It's $5 & worth it");
    expect(args).toContain("subtitle=A subtitle (with punctuation)");
    expect(args.slice(-5)).toEqual(["-map", "1", "-map", "0:a", ffmpegOutputPath]);
  });

  it("derives the temporary container from the downloaded file path", async () => {
    const sourcePath = path.join(testDirectory, "episode.m4a");
    fs.writeFileSync(sourcePath, "source audio");
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    expect(spawnWithPromise.mock.calls[0][1].at(-1)).toBe(ffmpegOutputPath);
  });

  it("preserves the video stream when embedding metadata and artwork into a video file", async () => {
    const sourcePath = path.join(testDirectory, "episode.mp4");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source video");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).toContain(imagePath);
    expect(args).toContain("copy");
    expect(args).toContain("-disposition:v:0");
    expect(args).toContain("attached_pic");
    expect(args).not.toContain("0:a");
    expect(args.slice(-5)).toEqual(["-map", "1", "-map", "0", ffmpegOutputPath]);
  });

  it("preserves video containers that do not support attached artwork", async () => {
    const sourcePath = path.join(testDirectory, "episode.webm");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source video");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).not.toContain(imagePath);
    expect(args).not.toContain("attached_pic");
    expect(args.slice(-3)).toEqual(["-map", "0", ffmpegOutputPath]);
  });

  it("still embeds artwork as the first video stream for audio files", async () => {
    const sourcePath = path.join(testDirectory, "episode.mp3");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source audio");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).toContain("-disposition:v:0");
    expect(args).toContain("attached_pic");
    expect(args.slice(-5)).toEqual(["-map", "1", "-map", "0:a", ffmpegOutputPath]);
  });

  it("copies JPEG artwork into an m4a file without re-encoding", async () => {
    const sourcePath = path.join(testDirectory, "episode.m4a");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source audio");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).not.toContain("mjpeg");
  });

  it("copies PNG artwork into an m4a file without re-encoding", async () => {
    const sourcePath = path.join(testDirectory, "episode.m4a");
    const imagePath = path.join(testDirectory, "cover.png");
    fs.writeFileSync(sourcePath, "source audio");
    fs.writeFileSync(imagePath, PNG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).not.toContain("mjpeg");
  });

  it.each([
    ["episode.m4a", {}],
    ["episode.mp4", {}],
    ["episode.m4a", { bitrate: "64k" }],
    ["episode.mp3", {}],
    ["episode.wav", { audioFormat: "mp3" }],
  ])("re-encodes WebP artwork to mjpeg for %s %j", async (fileName, options) => {
    const sourcePath = path.join(testDirectory, fileName);
    const imagePath = path.join(testDirectory, "cover.webp");
    fs.writeFileSync(sourcePath, "source media");
    fs.writeFileSync(imagePath, WEBP_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      ...options,
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    const codecIndex = args.indexOf("-c:v:0");
    expect(args.slice(codecIndex, codecIndex + 4)).toEqual(["-c:v:0", "mjpeg", "-q:v:0", "2"]);
    expect(codecIndex).toBeGreaterThan(args.indexOf("copy"));
    expect(args).toContain("-disposition:v:0");
    expect(args.slice(-5, -3)).toEqual(["-map", "1"]);
  });

  it("extracts only the audio when converting a video file to an audio format", async () => {
    const sourcePath = path.join(testDirectory, "episode.mp4");
    const imagePath = path.join(testDirectory, "cover.jpg");
    fs.writeFileSync(sourcePath, "source video");
    fs.writeFileSync(imagePath, JPEG_HEADER);
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg, spawnWithPromise } = await loadRunFfmpeg();

    await runFfmpeg({
      audioFormat: "mp3",
      embedMetadata: true,
      episodeImageOutputPath: imagePath,
      feed,
      item,
      itemIndex: 0,
      outputPath: sourcePath,
    });

    const args = spawnWithPromise.mock.calls[0][1];
    expect(args).toContain("libmp3lame");
    expect(args).toContain("-disposition:v:0");
    expect(args).toContain("attached_pic");
    expect(args.slice(-5)).toEqual(["-map", "1", "-map", "0:a", ffmpegOutputPath]);
  });

  it("keeps the source and removes temporary output when ffmpeg fails", async () => {
    const sourcePath = path.join(testDirectory, "episode.mp3");
    fs.writeFileSync(sourcePath, "source audio");
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg } = await loadRunFfmpeg({ reject: true });

    await expect(
      runFfmpeg({
        bitrate: "128k",
        feed,
        item,
        itemIndex: 0,
        outputPath: sourcePath,
      }),
    ).rejects.toThrow("ffmpeg failed");

    expect(fs.readFileSync(sourcePath, "utf8")).toBe("source audio");
    expect(fs.existsSync(ffmpegOutputPath)).toBe(false);
    expect(fs.readdirSync(testDirectory).some((name) => name.startsWith(".podcast-dl-"))).toBe(
      false,
    );
  });

  it("does not replace a converted output created by another process", async () => {
    const sourcePath = path.join(testDirectory, "episode.wav");
    const finalPath = path.join(testDirectory, "episode.mp3");
    fs.writeFileSync(sourcePath, "source audio");
    fs.writeFileSync(finalPath, "existing conversion");
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg } = await loadRunFfmpeg();

    await expect(
      runFfmpeg({
        audioFormat: "mp3",
        feed,
        item,
        itemIndex: 0,
        outputPath: sourcePath,
      }),
    ).rejects.toMatchObject({ code: "EEXIST" });

    expect(fs.readFileSync(sourcePath, "utf8")).toBe("source audio");
    expect(fs.readFileSync(finalPath, "utf8")).toBe("existing conversion");
    expect(fs.existsSync(ffmpegOutputPath)).toBe(false);
  });

  it("keeps the source and removes temporary output when finalizing fails", async () => {
    const sourcePath = path.join(testDirectory, "episode.wav");
    fs.writeFileSync(sourcePath, "source audio");
    const { feed, item } = createFeedAndItem();
    const { runFfmpeg } = await loadRunFfmpeg();
    vi.spyOn(fs, "linkSync").mockImplementationOnce(() => {
      throw new Error("publish failed");
    });

    await expect(
      runFfmpeg({
        audioFormat: "mp3",
        feed,
        item,
        itemIndex: 0,
        outputPath: sourcePath,
      }),
    ).rejects.toThrow("publish failed");

    expect(fs.readFileSync(sourcePath, "utf8")).toBe("source audio");
    expect(fs.existsSync(ffmpegOutputPath)).toBe(false);
    expect(fs.readdirSync(testDirectory).some((name) => name.startsWith(".podcast-dl-"))).toBe(
      false,
    );
  });
});
