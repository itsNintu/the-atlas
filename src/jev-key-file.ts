import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { isAbsolute } from "node:path";

// This is one assignment, never a shell script or a general environment file.
// Reopen for each check so a withdrawn or replaced key cannot stay cached.
export function readJevKeyFile(path: string) {
  if (!isAbsolute(path)) return;
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096 ||
          (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid?.()) return;
      // Bound the actual read even if the file grows after fstat.
      const buffer = Buffer.alloc(stat.size + 1);
      if (readSync(fd, buffer, 0, buffer.length, 0) !== stat.size) return;
      const line = buffer.toString("utf8", 0, stat.size).trim();
      return /^(?:export )?THE_ATLAS_JEV_API_KEY=(["']?)([a-zA-Z0-9._~+/=-]{16,2048})\1$/.exec(line)?.[2];
    } finally {
      closeSync(fd);
    }
  } catch {
    // A path or filesystem error can contain private information.
    return;
  }
}
