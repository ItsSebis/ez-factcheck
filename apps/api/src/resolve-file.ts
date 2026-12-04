import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

/**
 * A relative file setting (LEGAL_FILE=./config/legal.json in .env) is meant relative to the project
 * folder, but a process started from apps/api (pnpm --filter ... dev) has another working
 * directory. Try the working directory first, then each folder above it; an absolute path or a
 * file that is nowhere is used as given (and fails with the usual message).
 */
export function resolveFile(path: string, cwd: string = process.cwd()): string {
  if (isAbsolute(path)) return path;
  for (let dir = cwd, i = 0; i < 5; i++, dir = dirname(dir)) {
    const candidate = join(dir, path);
    if (existsSync(candidate)) return candidate;
  }
  return path;
}
