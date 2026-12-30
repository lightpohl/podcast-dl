import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runExec } from "./exec.js";
import { escapeArgForShell } from "./util.js";

const { exec } = vi.hoisted(() => ({
  exec: vi.fn((command, options, callback) => callback(null)),
}));

vi.mock("child_process", () => ({ exec }));

describe("runExec", () => {
  beforeEach(() => {
    exec.mockClear();
  });

  it.each(["How to Make $$$", "Rock $& Roll", "Before $` After", "It's 5$'s Worth"])(
    "passes %s to the command unchanged",
    async (title) => {
      const basePath = path.resolve("podcasts", title);
      const episodeFilename = `${title}.mp3`;
      const outputPodcastPath = path.join(basePath, episodeFilename);
      const episodeMediaUrl = `https://example.com/episode.mp3?name=${title}`;

      await runExec({
        exec: "run {{episode_path}} {{episode_path_base}} {{episode_filename}} {{episode_filename_base}} {{url}}",
        basePath,
        outputPodcastPath,
        episodeFilename,
        episodeMediaUrl,
      });

      const args = [
        outputPodcastPath,
        basePath,
        episodeFilename,
        title,
        new URL(episodeMediaUrl).href,
      ];
      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec.mock.calls[0][0]).toBe(`run ${args.map(escapeArgForShell).join(" ")}`);
    },
  );

  it("doesn't expand placeholders that appear inside a value", async () => {
    const episodeFilename = "a {{url}} b.mp3";
    const outputPodcastPath = path.resolve("podcasts", episodeFilename);

    await runExec({
      exec: "run {{episode_path}} {{url}}",
      basePath: path.resolve("podcasts"),
      outputPodcastPath,
      episodeFilename,
      episodeMediaUrl: "https://example.com/a.mp3?a=1;echo",
    });

    expect(exec.mock.calls[0][0]).toBe(
      `run ${escapeArgForShell(outputPodcastPath)} ${escapeArgForShell("https://example.com/a.mp3?a=1;echo")}`,
    );
  });

  it("doesn't kill a command that prints more than the default buffer", async () => {
    const { exec: realExec } = await vi.importActual("child_process");
    exec.mockImplementationOnce(realExec);

    await expect(
      runExec({
        exec: `"${process.execPath}" -e "process.stdout.write(Buffer.alloc(3000000, 97))"`,
        basePath: path.resolve("podcasts"),
        outputPodcastPath: path.resolve("podcasts", "a.mp3"),
        episodeFilename: "a.mp3",
        episodeMediaUrl: "https://example.com/a.mp3",
      }),
    ).resolves.toBeUndefined();
  });

  describe("on Windows", () => {
    const originalPlatform = process.platform;

    beforeEach(() => {
      Object.defineProperty(process, "platform", { value: "win32", configurable: true });
    });

    afterEach(() => {
      Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    });

    it("keeps quotes and percent signs from reaching cmd.exe unescaped", async () => {
      await runExec({
        exec: "run {{episode_filename}} {{url}}",
        basePath: "C:\\podcasts",
        outputPodcastPath: "C:\\podcasts\\100%PATH%.mp3",
        episodeFilename: "100%PATH%.mp3",
        episodeMediaUrl: 'https://example.com/a.mp3?x="&calc&"',
      });

      expect(exec.mock.calls[0][0]).toBe(
        'run "100%%cd:~,%PATH%%cd:~,%.mp3" "https://example.com/a.mp3?x=%%cd:~,%22&calc&%%cd:~,%22"',
      );
    });
  });
});
