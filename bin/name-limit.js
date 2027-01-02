import { createHash } from "crypto";
import fs from "fs";
import path from "path";

const MAX_NAME_SIZE = 255;

// 86 characters but 258 bytes, so it is only too long where bytes are counted
const PROBE_NAME = "夏".repeat(86);

const countsBytesCache = new Map();

// Most Linux filesystems limit names to 255 bytes, while others (APFS, NTFS, and
// mounts of them on Linux) count characters. Ask the filesystem instead of going
// by the OS, so names that already work don't change.
const getCountsBytes = (dir) => {
  const resolvedDir = path.resolve(dir);

  if (!countsBytesCache.has(resolvedDir)) {
    let existingDir = resolvedDir;
    while (!fs.existsSync(existingDir) && path.dirname(existingDir) !== existingDir) {
      existingDir = path.dirname(existingDir);
    }

    let countsBytes = false;
    try {
      fs.lstatSync(path.join(existingDir, PROBE_NAME));
    } catch (error) {
      countsBytes = error?.code === "ENAMETOOLONG";
    }

    countsBytesCache.set(resolvedDir, countsBytes);
  }

  return countsBytesCache.get(resolvedDir);
};

const getByteSize = (value) => Buffer.byteLength(value);
const getCharSize = (value) => value.length;

// End shortened names with a hash of the full name, so that titles which only
// differ at the end don't get the same filename.
const shortenName = ({ name, ext, fullName, getSize }) => {
  const hash = createHash("sha256").update(fullName.normalize("NFC")).digest("hex").slice(0, 8);
  const suffix = `-${hash}`;
  let remaining = MAX_NAME_SIZE - getSize(suffix) - getSize(ext);
  let result = "";

  // Iterate by code point to avoid cutting a character in half
  for (const char of name) {
    remaining -= getSize(char);
    if (remaining < 0) {
      break;
    }

    result += char;
  }

  return result + suffix;
};

// Shorten a name (without its extension) if the filesystem of `dir` can't store it
export const fitNameToFilesystem = ({ name, ext = "", fullName = name, dir }) => {
  if (getByteSize(name + ext) <= MAX_NAME_SIZE || !getCountsBytes(dir)) {
    return name;
  }

  return shortenName({ name, ext, fullName, getSize: getByteSize });
};

export const replaceExtension = (outputPath, ext) => {
  const currentExt = path.extname(outputPath);
  const pathWithoutExt = currentExt ? outputPath.slice(0, -currentExt.length) : outputPath;
  const newPath = pathWithoutExt + ext;

  const dir = path.dirname(outputPath);
  const currentName = path.basename(outputPath);
  const newName = path.basename(newPath);

  // Bytes are never fewer than characters, so most names can skip the filesystem check
  if (getByteSize(newName) <= MAX_NAME_SIZE) {
    return newPath;
  }

  // Only step in when the new extension is what makes the name too long
  const getSize = getCountsBytes(dir) ? getByteSize : getCharSize;
  if (getSize(currentName) > MAX_NAME_SIZE || getSize(newName) <= MAX_NAME_SIZE) {
    return newPath;
  }

  const name = path.basename(pathWithoutExt);
  return path.join(dir, shortenName({ name, ext, fullName: name, getSize }) + ext);
};
