import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getUrlFeed } from "./util.js";

let baseUrl;
let pages;
let requests;
let server;

const makePage = ({ guids }) => `<?xml version="1.0"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>Example Podcast</title>
    ${guids
      .map(
        (guid) => `<item>
          <title>Episode ${guid}</title>
          <guid>${guid}</guid>
          <podcast:chapters url="https://example.com/${guid}.json" type="application/json+chapters" />
        </item>`,
      )
      .join("")}
  </channel>
</rss>`;

beforeEach(async () => {
  pages = {};
  requests = [];
  server = http.createServer((req, res) => {
    requests.push(req);
    res.statusCode = pages[req.url] ? 200 : 500;
    res.end(pages[req.url]);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("getUrlFeed", () => {
  it("sends the custom user agent with the feed request", async () => {
    pages["/rss"] = makePage({ guids: ["1"] });

    await getUrlFeed(`${baseUrl}/rss`, { userAgent: "custom/1.0" });

    expect(requests[0].headers["user-agent"]).toBe("custom/1.0");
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
});
