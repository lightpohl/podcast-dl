import { createHash } from "crypto";
import fs from "fs";
import path from "path";

const MAX_NAME_BYTES = 255;

// Two-part extensions are kept whole. Anything longer than a plausible extension
// is text that happens to contain a period.
const EXT_REGEX = /(\.(meta|chapters))?\.[^.]{1,20}$/;

// Most Linux filesystems limit names to 255 bytes, while others (APFS, NTFS, and
// mounts of them on Linux) count characters. Ask the filesystem about the exact
// name instead of guessing, so names that already work never change.
const isNameTooLong = (dir, name) => {
  if (Buffer.byteLength(name) <= MAX_NAME_BYTES) {
    return false;
  }

  let existingDir = dir;
  while (!fs.existsSync(existingDir) && path.dirname(existingDir) !== existingDir) {
    existingDir = path.dirname(existingDir);
  }

  try {
    fs.lstatSync(path.join(existingDir, name));
    return false;
  } catch (error) {
    return error?.code === "ENAMETOOLONG";
  }
};

// End shortened names with a hash of the full name, so that titles which only
// differ at the end don't get the same filename. Changing the format would make
// people download these episodes again.
const shortenName = (name) => {
  const ext = name.match(EXT_REGEX)?.[0] ?? "";
  const stem = name.slice(0, name.length - ext.length);
  const hash = createHash("sha256").update(stem).digest("hex").slice(0, 8);
  const suffix = `-${hash}${ext}`;
  let remaining = MAX_NAME_BYTES - Buffer.byteLength(suffix);
  let result = "";

  // Iterate by code point to avoid cutting a character in half
  for (const char of stem) {
    remaining -= Buffer.byteLength(char);
    if (remaining < 0) {
      break;
    }

    result += char;
  }

  return result + suffix;
};

/*
  Shorten each part of a path that its filesystem can't store.
  Call this on a complete path, right before using it on disk. Changing the
  extension afterwards could give a different result than fitting the final name.
*/
export const fitPathToFilesystem = (outputPath) => {
  const dir = path.dirname(outputPath);
  if (dir === outputPath) {
    return outputPath;
  }

  const name = path.basename(outputPath);
  const fittedDir = fitPathToFilesystem(dir);
  const fittedName = isNameTooLong(fittedDir, name) ? shortenName(name) : name;

  return fittedDir === dir && fittedName === name ? outputPath : path.join(fittedDir, fittedName);
};
