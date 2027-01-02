import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform");

const setPlatform = (value) => {
  Object.defineProperty(process, "platform", { ...platformDescriptor, value });
};

const loadNaming = async (maxLengthFilename, platform = process.platform) => {
  vi.resetModules();
  setPlatform(platform);
  const previousMaxLengthFilename = process.env.MAX_LENGTH_FILENAME;

  if (maxLengthFilename === undefined) {
    delete process.env.MAX_LENGTH_FILENAME;
  } else {
    process.env.MAX_LENGTH_FILENAME = `${maxLengthFilename}`;
  }

  try {
    return await import("./naming.js");
  } finally {
    Object.defineProperty(process, "platform", platformDescriptor);

    if (previousMaxLengthFilename === undefined) {
      delete process.env.MAX_LENGTH_FILENAME;
    } else {
      process.env.MAX_LENGTH_FILENAME = previousMaxLengthFilename;
    }
  }
};

afterEach(() => {
  delete process.env.MAX_LENGTH_FILENAME;
});

describe("getSafeName", () => {
  it("replaces periods before sanitizing the filename", async () => {
    const { getSafeName } = await loadNaming();

    expect(getSafeName("2024.01.02.Episode.mp3")).toBe("2024_01_02_Episode_mp3");
  });

  it("keeps accented characters in composed Unicode form", async () => {
    const { getSafeName } = await loadNaming();

    expect(getSafeName("á é í ó ö ú ü")).toBe("á é í ó ö ú ü");
  });
});

describe("getSimpleFilename", () => {
  it("reserves space for the extension when truncating", async () => {
    const { getSimpleFilename } = await loadNaming(10);

    expect(getSimpleFilename("abcdefghijk", ".mp3")).toBe("abcdef.mp3");
  });

  it("limits names to 255 bytes on Linux without splitting characters", async () => {
    const { getSimpleFilename } = await loadNaming(undefined, "linux");

    expect(getSimpleFilename("夏".repeat(90), ".mp3")).toBe(`${"夏".repeat(83)}.mp3`);
    expect(getSimpleFilename(`a${"😀".repeat(90)}`, ".mp3")).toBe(`a${"😀".repeat(62)}.mp3`);
    expect(getSimpleFilename("夏".repeat(90))).toBe("夏".repeat(85));
  });

  it("keeps Linux names that already fit unchanged", async () => {
    const { getSimpleFilename } = await loadNaming(undefined, "linux");
    const { getSimpleFilename: getShortFilename } = await loadNaming(84, "linux");

    expect(getSimpleFilename("夏".repeat(83), ".mp3")).toBe(`${"夏".repeat(83)}.mp3`);
    expect(getSimpleFilename("a".repeat(300), ".mp3")).toBe(`${"a".repeat(251)}.mp3`);
    expect(getShortFilename("夏".repeat(90), ".mp3")).toBe(`${"夏".repeat(80)}.mp3`);
  });

  it("lets a higher MAX_LENGTH_FILENAME raise the Linux byte limit", async () => {
    const { getSimpleFilename } = await loadNaming(600, "linux");

    expect(getSimpleFilename("夏".repeat(90), ".mp3")).toBe(`${"夏".repeat(90)}.mp3`);
  });

  it.each(["darwin", "win32"])("counts characters instead of bytes on %s", async (platform) => {
    const { getSimpleFilename } = await loadNaming(undefined, platform);

    expect(getSimpleFilename("夏".repeat(300), ".mp3")).toBe(`${"夏".repeat(251)}.mp3`);
  });
});

describe("getItemFilename", () => {
  it("builds nested filenames from template replacements and filters", async () => {
    const { getItemFilename } = await loadNaming();

    const result = getItemFilename({
      item: {
        _originalIndex: 2,
        title: "  Great Episode! S01E02  ",
        pubDate: "2024-01-02T12:00:00.000Z",
        guid: "episode-guid",
        itunes: { duration: "42:10" },
      },
      ext: ".mp3",
      url: "https://example.com/audio.mp3",
      feed: {
        title: " My Podcast ",
        link: "https://example.com/show",
        items: new Array(15).fill(null),
      },
      template:
        "{{podcast_title|trim|dash}}/{{release_date}}-{{release_time}}-{{episode_num}}-{{title|trim|strip_special|underscore}}-{{custom_0|uppercase}}",
      width: 3,
      customTemplateOptions: ["S\\d+E\\d+"],
    });

    expect(result).toBe(
      path.join("My-Podcast", "20240102-120000-013-Great_Episode_S01E02-S01E02.mp3"),
    );
  });

  it.each([
    ["S01: E01!", "S01 E01"],
    ["Café #5: naïve?", "Café 5 naïve"],
    ["Cafe\u0301!", "Café"],
    ["第12回 「夏の話」をしよう！", "第12回 夏の話をしよう"],
    ["Выпуск №3", "Выпуск 3"],
    ["हिन्दी: भाग 1", "हिन्दी भाग 1"],
    ["I \u2764\uFE0F Radio 1\uFE0F\u20E3", "I  Radio 1"],
    [
      "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645!",
      "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
    ],
    ["\u0DC1\u0DCA\u200D\u0DBB\u0DD3!", "\u0DC1\u0DCA\u200D\u0DBB\u0DD3"],
    ["Family \u{1F468}\u200D\u{1F469}\u200D\u{1F467} 1", "Family  1"],
    ["Love \u2764\uFE0F\u200D\u{1F525} 1", "Love  1"],
    ["Epi\u200Csode\u200D 1", "Episode 1"],
  ])("strips only special characters from %j", async (title, expected) => {
    const { getItemFilename } = await loadNaming();

    const result = getItemFilename({
      item: { _originalIndex: 0, title },
      ext: ".mp3",
      url: "https://example.com/audio.mp3",
      feed: { items: [null] },
      template: "{{title|strip_special}}",
      width: 1,
    });

    expect(result).toBe(`${expected}.mp3`);
  });

  it("truncates directory and file segments independently", async () => {
    const { getItemFilename } = await loadNaming(8);

    const result = getItemFilename({
      item: {
        _originalIndex: 0,
        title: "123456789",
      },
      ext: ".mp3",
      url: "https://example.com/audio.mp3",
      feed: {
        title: "ABCDEFGHI",
        items: [null],
      },
      template: "{{podcast_title}}/{{title}}",
      width: 1,
    });

    expect(result).toBe(path.join("ABCDEFGH", "1234.mp3"));
  });
});

describe("getFolderName", () => {
  it("applies filters and then sanitizes the final folder name", async () => {
    const { getFolderName } = await loadNaming();

    expect(
      getFolderName({
        feed: { title: "  My/Podcast.Name  " },
        template: "{{podcast_title|trim|underscore}}",
      }),
    ).toBe("My_Podcast_Name");
  });

  it("keeps non-English letters with the strip_special filter", async () => {
    const { getFolderName } = await loadNaming();

    expect(
      getFolderName({
        feed: { title: "Café: \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645!" },
        template: "./{{podcast_title|strip_special}}",
      }),
    ).toBe("./Café \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645");
  });
});
