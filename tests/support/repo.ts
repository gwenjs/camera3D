import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
export { ROOT as root };

/** The file text, or "" when the file is absent, so a red test is an assertion, never ENOENT. */
export function readText(file: string): string {
  return existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), "utf8") : "";
}

/** The parsed JSON file, or {} when the file is absent. */
export function readJson(file: string): Record<string, unknown> {
  const text = readText(file);
  const value: unknown = text === "" ? {} : JSON.parse(text);
  return isRecord(value) ? value : {};
}

/** The object field of a parsed JSON file, or {} when it is absent or not an object. */
export function section(json: Record<string, unknown>, field: string): Record<string, unknown> {
  const value = json[field];
  return isRecord(value) ? value : {};
}

/** Every .ts file under the given directories, as a path relative to the root. node_modules is skipped. */
export function sourceFiles(dirs: string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (!existsSync(join(ROOT, dir))) return;
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".ts")) out.push(rel);
    }
  };
  for (const dir of dirs) walk(dir);
  return out.sort();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
