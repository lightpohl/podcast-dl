import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { promisify } from "util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitPathToFilesystem } from "./name-limit.js";

const execFileAsync = promisify(execFile);
const binPath = fileURLToPath(new URL("./bin.js", import.meta.url));

let testDirectory;

const makeError = (code) => Object.assign(new Error(code), { code });

// Make the filesystem check behave the same on every machine running the tests.
// Folders in `characterDirs` are on a filesystem that counts characters.
const mockByteLimit = ({ characterDirs = [] } = {}) =>
  vi.spyOn(fs, "lstatSync").mockImplementation((file) => {
    const countsBytes = !characterDirs.includes(path.dirname(file));
    const name = path.basename(file);
    const size = countsBytes ? Buffer.byteLength(name) : name.length;
    throw makeError(size > 255 ? "ENAMETOOLONG" : "ENOENT");
  });

const fitName = (name) => path.basename(fitPathToFilesystem(path.join(testDirectory, name)));

beforeEach(() => {
  testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-name-limit-"));
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(testDirectory, { recursive: true, force: true });
});

describe("fitPathToFilesystem", () => {
  // These exact names must never change, or people download the episodes again
  it.each([
    [`${"夏".repeat(90)}.mp3`, `${"夏".repeat(80)}-b75d3b66.mp3`],
    [`${"夏".repeat(90)}.meta.json`, `${"夏".repeat(78)}-b75d3b66.meta.json`],
    [`${"夏".repeat(90)}.chapters.json`, `${"夏".repeat(77)}-b75d3b66.chapters.json`],
    ["夏".repeat(90), `${"夏".repeat(82)}-b75d3b66`],
    [`a${"😀".repeat(90)}.mp3`, `a${"😀".repeat(60)}-e7249a41.mp3`],
  ])("shortens names the filesystem rejects (%#)", (name, expected) => {
    mockByteLimit();

    expect(fitName(name)).toBe(expected);
  });

  it("keeps names of up to 255 bytes without checking the filesystem", () => {
    const lstat = mockByteLimit();
    const name = `${"夏".repeat(83)}ab.mp3`;

    expect(Buffer.byteLength(name)).toBe(255);
    expect(fitName(name)).toBe(name);
    expect(lstat).not.toHaveBeenCalled();
  });

  it("keeps long names where characters are counted", () => {
    mockByteLimit({ characterDirs: [testDirectory] });

    expect(fitName("夏".repeat(255))).toBe("夏".repeat(255));
  });

  it.each(["EACCES", "EIO", "ENOTDIR"])("keeps the name when the check fails (%s)", (code) => {
    vi.spyOn(fs, "lstatSync").mockImplementation(() => {
      throw makeError(code);
    });

    expect(fitName("夏".repeat(90))).toBe("夏".repeat(90));
  });

  it("doesn't mistake text after a period for an extension", () => {
    mockByteLimit();

    expect(fitName(`Vol. ${"夏".repeat(90)}`)).toMatch(/^Vol\. 夏+-[0-9a-f]{8}$/);
  });

  it("checks every folder against the filesystem it is on", () => {
    const mountedDir = path.join(testDirectory, "mounted");
    fs.mkdirSync(mountedDir);
    mockByteLimit({ characterDirs: [mountedDir] });
    const long = "夏".repeat(90);

    expect(fitPathToFilesystem(path.join(mountedDir, long, `${long}.mp3`))).toBe(
      path.join(mountedDir, long, `${long}.mp3`),
    );
    expect(fitPathToFilesystem(path.join(testDirectory, long, "missing", `${long}.mp3`))).toBe(
      path.join(testDirectory, fitName(long), "missing", fitName(`${long}.mp3`)),
    );
  });

  it("returns paths that already fit unchanged", () => {
    expect(fitPathToFilesystem("./Podcast/../archive.json")).toBe("./Podcast/../archive.json");
    expect(fitPathToFilesystem(path.resolve("/"))).toBe(path.resolve("/"));
  });
});

// Too long on any filesystem, so this also covers the CLI on macOS
it("shortens folders and archive files with text around a long podcast title", async () => {
  const feedPath = path.join(testDirectory, "feed.xml");
  const title = "a".repeat(300);
  fs.writeFileSync(feedPath, `<rss version="2.0"><channel><title>${title}</title></channel></rss>`);

  const args = ["--file", feedPath, "--include-meta"];
  args.push("--out-dir", "./Pod - {{podcast_title}}", "--archive", "./{{podcast_title}}.json");
  await execFileAsync(process.execPath, [binPath, ...args], { cwd: testDirectory });
  const { stdout } = await execFileAsync(process.execPath, [binPath, ...args], {
    cwd: testDirectory,
  });

  expect(stdout).toContain("Feed metadata exists in archive");
  const names = fs.readdirSync(testDirectory).filter((name) => name !== "feed.xml");
  expect(names.sort()).toEqual([
    expect.stringMatching(/^Pod - a{240}-[0-9a-f]{8}$/),
    expect.stringMatching(/^a{241}-[0-9a-f]{8}\.json$/),
  ]);
  expect(fs.readdirSync(path.join(testDirectory, names[0]))).toEqual([
    `${"a".repeat(245)}.meta.json`,
  ]);
});
