import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

      const args = [outputPodcastPath, basePath, episodeFilename, title, episodeMediaUrl];
      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec.mock.calls[0][0]).toBe(`run ${args.map(escapeArgForShell).join(" ")}`);
    },
  );
});
