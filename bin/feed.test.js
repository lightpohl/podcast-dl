import { execFile } from "child_process";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { promisify } from "util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rssParser from "../lib/rss-parser/parser.js";
import { getChaptersUrl, getUrlFeed } from "./util.js";

const execFileAsync = promisify(execFile);
const binPath = fileURLToPath(new URL("./bin.js", import.meta.url));

let baseUrl;
let pages;
let requests;
let server;

const makePage = ({ guids, next, self, mediaUrl }) => `<?xml version="1.0"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>Example Podcast</title>
    ${self ? `<atom:link rel="self" href="${self}" />` : ""}
    ${next ? `<atom:link rel="next" href="${next}" />` : ""}
    ${guids
      .map(
        (guid) => `<item>
          <title>Episode ${guid}</title>
          <guid>${guid}</guid>
          <podcast:chapters url="https://example.com/${guid}.json" type="application/json+chapters" />
          ${mediaUrl ? `<enclosure url="${mediaUrl}" type="audio/mpeg" />` : ""}
        </item>`,
      )
      .join("")}
  </channel>
</rss>`;

const getGuids = (feed) => feed.items.map(({ guid }) => guid);

beforeEach(async () => {
  pages = {};
  requests = [];
  server = http.createServer((req, res) => {
    requests.push(req);
    if (req.url === "/moved") {
      res.writeHead(301, { location: "/rss" });
      res.end("Moved");
      return;
    }

    res.statusCode = pages[req.url] ? 200 : 500;
    res.end(pages[req.url]);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
});

describe("feed redirects", () => {
  it("doesn't leave a connection open that keeps the process running", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-feed-"));
    // Never close idle connections from the server side, which would mask a leak
    server.keepAliveTimeout = 0;
    pages["/rss"] = makePage({ guids: [] });

    try {
      // Rejects if the process has to be killed at the timeout
      const { stdout } = await execFileAsync(
        process.execPath,
        [binPath, "--url", `${baseUrl}/moved`, "--out-dir", directory],
        { timeout: 4000 },
      );
      expect(stdout).toContain("No episodes found to download");
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("relative feed links", () => {
  it.each([
    ["self", { self: "/rss" }],
    ["next", { next: "/rss?page=2" }],
  ])("doesn't crash on a relative %s link", async (_, links) => {
    pages["/rss"] = makePage({ guids: ["1"], ...links });

    const { stdout } = await execFileAsync(process.execPath, [
      binPath,
      "--url",
      `${baseUrl}/rss`,
      "--list",
      "json",
    ]);

    expect(JSON.parse(stdout)).toMatchObject([{ title: "Episode 1" }]);
  });

  it("matches the archive by the requested URL, not a relative next link", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-feed-"));
    const outDir = path.join(directory, "episodes");
    const archive = path.join(directory, "archive.json");
    fs.writeFileSync(archive, JSON.stringify(["127.0.0.1/rss-1"]));
    pages["/rss"] = makePage({ guids: ["1"], next: "/rss/2", mediaUrl: `${baseUrl}/1.mp3` });
    pages["/1.mp3"] = "audio";

    try {
      const args = [binPath, "--url", `${baseUrl}/rss`, "--out-dir", outDir, "--archive", archive];
      await execFileAsync(process.execPath, args);
      expect(fs.readdirSync(outDir)).toEqual([]);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("getUrlFeed", () => {
  it("only requests the first page by default", async () => {
    pages["/rss"] = makePage({ guids: ["3"], next: "/rss?page=2" });

    const feed = await getUrlFeed(`${baseUrl}/rss`);

    expect(getGuids(feed)).toEqual(["3"]);
    expect(requests).toHaveLength(1);
    expect(getChaptersUrl(feed.items[0])).toBe("https://example.com/3.json");
  });

  it("follows relative and absolute next links, dropping repeated episodes", async () => {
    pages["/rss"] = makePage({ guids: ["4", "3"], next: "/rss?page=2" });
    pages["/rss?page=2"] = makePage({ guids: ["3", "2"], next: `${baseUrl}/rss?page=3` });
    pages["/rss?page=3"] = makePage({ guids: ["1"] });

    const feed = await getUrlFeed(`${baseUrl}/rss`, { followPages: true });

    expect(getGuids(feed)).toEqual(["4", "3", "2", "1"]);
  });

  it("stops when pages link back to each other", async () => {
    pages["/rss"] = makePage({ guids: ["2"], next: "/rss?page=2" });
    pages["/rss?page=2"] = makePage({ guids: ["1"], next: "/rss" });

    const feed = await getUrlFeed(`${baseUrl}/rss`, { followPages: true });

    expect(getGuids(feed)).toEqual(["2", "1"]);
    expect(requests).toHaveLength(2);
  });

  it("stops when a page adds no new episodes", async () => {
    pages["/rss"] = makePage({ guids: ["1"], next: "/rss?page=2" });
    pages["/rss?page=2"] = makePage({ guids: ["1"], next: "/rss?page=3" });

    const feed = await getUrlFeed(`${baseUrl}/rss`, { followPages: true });

    expect(getGuids(feed)).toEqual(["1"]);
    expect(requests).toHaveLength(2);
  });

  it("exits instead of returning a partial feed when a page fails", async () => {
    pages["/rss"] = makePage({ guids: ["2"], next: "/rss?page=2" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });

    await expect(getUrlFeed(`${baseUrl}/rss`, { followPages: true })).rejects.toThrow("exit 1");
  });

  it("sends the custom user agent with every page request", async () => {
    pages["/rss"] = makePage({ guids: ["2"], next: "/rss?page=2" });
    pages["/rss?page=2"] = makePage({ guids: ["1"] });

    await getUrlFeed(`${baseUrl}/rss`, { followPages: true, userAgent: "custom/1.0" });

    expect(requests.map(({ headers }) => headers["user-agent"])).toEqual([
      "custom/1.0",
      "custom/1.0",
    ]);
  });

  it("prefers the custom user agent over the parser config's", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-dl-feed-"));
    const parserConfig = path.join(directory, "config.json");
    fs.writeFileSync(
      parserConfig,
      JSON.stringify({ defaultRSS: 2, headers: { "user-agent": "config/1.0", "x-test": "yes" } }),
    );
    pages["/rss"] = makePage({ guids: ["1"] });

    try {
      await getUrlFeed(`${baseUrl}/rss`, { parserConfig });
      await getUrlFeed(`${baseUrl}/rss`, { parserConfig, userAgent: "custom/1.0" });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }

    expect(requests[1].headers["user-agent"]).toBe("custom/1.0");
    expect(requests[1].headers["x-test"]).toBe("yes");
  });

  it("sends decoded credentials from the feed URL", async () => {
    pages["/rss"] = makePage({ guids: ["2"], next: "/rss?page=2" });
    pages["/rss?page=2"] = makePage({ guids: ["1"] });

    await getUrlFeed(`${baseUrl.replace("://", "://user:p%40ss@")}/rss`, { followPages: true });

    const expected = `Basic ${Buffer.from("user:p@ss").toString("base64")}`;
    expect(requests.map(({ headers }) => headers.authorization)).toEqual([expected, expected]);
  });
});

describe("parseURL", () => {
  it.each([
    ["before responding", () => {}],
    ["partway through the body", (req, res) => res.write("<rss>")],
  ])("closes the connection when the server stalls %s", async (_, handler) => {
    server.removeAllListeners("request");
    const closed = new Promise((resolve) => {
      server.on("request", (req, res) => {
        res.on("close", resolve);
        handler(req, res);
      });
    });

    const parser = new rssParser({ timeout: 100 });

    await expect(parser.parseURL(`${baseUrl}/rss`)).rejects.toThrow(
      "Request timed out after 100ms",
    );
    await closed;
  });
});
