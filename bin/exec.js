import { exec } from "child_process";
import util from "util";
import { escapeArgForShell } from "./util.js";

export const execWithPromise = util.promisify(exec);

const TEMPLATE_REGEX =
  /{{(episode_path|episode_path_base|episode_filename|episode_filename_base|url)}}/g;

const escapeTemplateValue = (value) => {
  const escaped = escapeArgForShell(value);

  // cmd.exe expands %VAR% even inside quotes and has no escape for "%". The empty
  // expansion "%cd:~,%" after each one stops it from pairing up with a later "%".
  return process.platform === "win32" ? escaped.replace(/%/g, "%%cd:~,%") : escaped;
};

export const runExec = async ({
  exec,
  basePath,
  outputPodcastPath,
  episodeFilename,
  episodeMediaUrl,
}) => {
  const values = {
    episode_path: outputPodcastPath,
    episode_path_base: basePath,
    episode_filename: episodeFilename,
    episode_filename_base: episodeFilename.substring(0, episodeFilename.lastIndexOf(".")),
    url: new URL(episodeMediaUrl).href,
  };

  // Replace in a single pass, so a value that contains "{{url}}" isn't expanded again
  // inside its own quotes. The replacer function keeps "$" sequences literal.
  const execCmd = exec.replace(TEMPLATE_REGEX, (_, key) => escapeTemplateValue(values[key]));

  // exec always buffers output, and kills the command once it passes maxBuffer
  await execWithPromise(execCmd, { maxBuffer: Infinity });
};
