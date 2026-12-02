import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Camera3DPlugin } from "../src/plugin.js";

const ROOT = new URL("..", import.meta.url).pathname;

/** The file text, or "" when the file is absent, so a red test is an assertion, never ENOENT. */
function readText(file: string): string {
  return existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), "utf8") : "";
}

describe("repository shape", () => {
  it("declares the gwen manifest of the plugin it exports", () => {
    const plugin = Camera3DPlugin();

    expect(JSON.parse(readText("package.json"))).toMatchObject({
      gwen: { type: "plugin", provides: plugin.provides, requires: plugin.requires },
    });
  });

  it("runs the conformance workflow pinned by a full sha and keeps no custom stack job", () => {
    const ci = readText(".github/workflows/ci.yml");

    expect(ci).toMatch(
      /uses: gwenjs\/gwen\/\.github\/workflows\/plugin-conformance\.yml@[0-9a-f]{40}\b/,
    );
    expect(ci).not.toMatch(/stack-tarballs|registry\.mjs/);
  });

  it("builds the docs without the @gwenjs stack pins", () => {
    const docs = readText(".github/workflows/deploy-docs.yml");

    expect(docs).not.toMatch(/--frozen-lockfile/);
    // One ordered match: the live jq line (a "#" comment does not match), all four sections,
    // the move over package.json, the install, then the build.
    expect(docs).toMatch(
      /^\s+jq 'def strip: with_entries\(select\(\.key \| startswith\("@gwenjs\/"\) \| not\)\);[\s\S]*"dependencies","devDependencies","peerDependencies","peerDependenciesMeta"[\s\S]*\n\s+mv "\$RUNNER_TEMP\/package\.json" package\.json\n\s+pnpm install --no-frozen-lockfile --ignore-scripts\n[\s\S]*pnpm docs:build/m,
    );
  });

  it("builds the docs on pull requests and deploys only from main", () => {
    const docs = readText(".github/workflows/deploy-docs.yml");

    expect(docs).toMatch(/pull_request:\s+branches: \[main\]/);
    expect(docs).toMatch(/deploy:\n\s+if: github\.event_name != 'pull_request'/);
    expect(docs).toMatch(
      /group: \$\{\{ github\.event_name == 'pull_request' && format\('pages-pr-\{0\}', github\.event\.number\) \|\| 'pages' \}\}/,
    );
  });
});
