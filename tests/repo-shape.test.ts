import { describe, expect, it } from "vitest";
import { Camera3DPlugin } from "../src/plugin.js";
import { readJson, readText, section, sourceFiles } from "./support/repo.js";

const STACK_PIN = /^\d+\.\d+\.\d+-integration\.\d+\.g[0-9a-f]+$/;

describe("repository shape", () => {
  it("declares the gwen manifest of the plugin it exports", () => {
    const plugin = Camera3DPlugin();

    expect(JSON.parse(readText("package.json"))).toMatchObject({
      gwen: { type: "plugin", provides: plugin.provides, requires: plugin.requires },
    });
  });

  it("pins @gwenjs/core and @gwenjs/vite as exact dev dependencies and has no imports field", () => {
    const manifest = readJson("package.json");
    const dev = section(manifest, "devDependencies");

    expect(dev["@gwenjs/core"]).toMatch(STACK_PIN);
    expect(dev["@gwenjs/vite"]).toBe(dev["@gwenjs/core"]);
    expect(manifest).not.toHaveProperty("imports");
  });

  it("src and tests import the core only through #gwen entries, the schema, core/testing and core/node", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(["src", "tests", "examples"])) {
      for (const match of readText(file).matchAll(
        /^(?:import|export)\b[^;]*?\bfrom\s+["'](@gwenjs\/core(?:\/[^"']*)?)["']/gm,
      )) {
        const specifier = match[1];
        const testOnly = specifier === "@gwenjs/core/testing" || specifier === "@gwenjs/core/node";
        if (testOnly && file.startsWith("tests/")) continue;
        offenders.push(`${file}: ${specifier}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it("the library build resolves the #gwen entries with engineEntryAliases", () => {
    const config = readText("vite.config.ts");

    expect(config).toMatch(/import \{ engineEntryAliases \} from ["']@gwenjs\/vite["']/);
    expect(config).toMatch(/alias:\s*engineEntryAliases\(\)/);
  });

  it("the test config resolves the #gwen entries and inlines renderer-core, camera-core and plugin-conformance", () => {
    const config = readText("vitest.config.ts");

    expect(config).toMatch(/import \{ engineEntryAliases \} from ["']@gwenjs\/vite["']/);
    expect(config).toMatch(/alias:\s*engineEntryAliases\(\)/);
    // camera-core keeps #gwen ids in its built file: Vite must load it. plugin-conformance imports the
    // built entry: inlined, that import goes through Vite too, so the entry and the tests share one camera-core.
    expect(config).toMatch(
      /inline:\s*\[["']@gwenjs\/renderer-core["'],\s*["']@gwenjs\/camera-core["'],\s*["']@gwenjs\/plugin-conformance["']\]/,
    );
  });

  it("the editor types of the #gwen entries come from @gwenjs/vite/virtual in every tsconfig", () => {
    for (const file of ["tsconfig.json", "tsconfig.test.json"]) {
      const types = section(readJson(file), "compilerOptions").types;

      expect({ file, types: Array.isArray(types) ? types : [] }).toEqual({
        file,
        types: expect.arrayContaining(["@gwenjs/vite/virtual"]),
      });
    }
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
