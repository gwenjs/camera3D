import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readJson, readText, root, section } from "./support/repo.js";

/** What `pnpm lint` gives to oxlint. */
const COMMAND = section(readJson("package.json"), "scripts").lint;
const ARGS = String(COMMAND).split(" ").slice(1);
const FOLDERS = ["src", "tests", "scripts"];
let work: string;

beforeAll(() => {
  // Out of the repository: other tests read the files of `src` at the same time.
  work = mkdtempSync(path.join(tmpdir(), "camera3d-lint-"));
  for (const folder of FOLDERS) mkdirSync(path.join(work, folder));
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

/** Runs the command of `pnpm lint`, with the rules of this repository, on one file of `folder`. */
function lint(folder: string, code: string) {
  for (const each of FOLDERS) writeFileSync(path.join(work, each, "file.ts"), "export {};\n");
  writeFileSync(path.join(work, folder, "file.ts"), code);
  const args = ARGS.map((arg) => (arg.endsWith(".json") ? path.join(root, arg) : arg));
  const bin = path.join(root, "node_modules/.bin/oxlint");
  const { status, stdout } = spawnSync(bin, args, { cwd: work, encoding: "utf8" });
  return { status, said: stdout };
}

describe("the lint of this repository (#61)", () => {
  it("the CI runs the command of pnpm lint, on src, tests and scripts", () => {
    expect(COMMAND).toBe(`oxlint --config oxlint.json ${FOLDERS.join(" ")}`);
    const step = /^ +- run: npx --yes oxlint@\S+ (.+)$/m;
    const [, inCi] = step.exec(readText(".github/workflows/ci.yml")) ?? [];
    expect(inCi).toBe(ARGS.join(" "));
  });

  it("no file of the repository has other rules", () => {
    const config = readJson("oxlint.json");

    expect(config).not.toHaveProperty("overrides");
    expect(config.ignorePatterns).toEqual(["dist/**", "node_modules/**"]);
  });

  it.each(
    [
      { fault: "an any", rule: "no-explicit-any", code: "export const a: any = 1;\n" },
      {
        fault: "an as",
        rule: "consistent-type-assertions",
        code: "export const a = 1 as number;\n",
      },
      { fault: "a !", rule: "no-non-null-assertion", code: "export const a = [1].at(0)!;\n" },
      { fault: "a var", rule: "no-var", code: "export var a = 1;\n" },
      { fault: "a let", rule: "prefer-const", code: "let a = 1;\nexport { a };\n" },
      { fault: "a ==", rule: "eqeqeq", code: "export const a = (b: number) => b == 1;\n" },
      { fault: "a @ts-ignore", rule: "ban-ts-comment", code: "// @ts-ignore\nexport {};\n" },
      { fault: "an unused variable", rule: "no-unused-vars", code: "const a = 1;\nexport {};\n" },
    ].flatMap((each) => ["src", "tests"].map((folder) => ({ ...each, folder }))),
  )("$fault in $folder makes it fail", ({ rule, code, folder }) => {
    const { status, said } = lint(folder, code);

    expect(said).toContain(rule);
    expect(status).toBe(1);
  });

  it("an as const passes", () => {
    expect(lint("src", "export const a = [1] as const;\n").status).toBe(0);
  });
});
