import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = new URL("..", import.meta.url).pathname;

/** The file text, or "" when the file is absent, so a red test is an assertion, never ENOENT. */
function readText(file: string): string {
  return existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), "utf8") : "";
}

/** The follow errors, in the order the docs list them. */
const FOLLOW_ERRORS = [
  { code: "CAMERA:FOLLOW_TARGET_DEAD", cls: "CameraFollowTargetDeadError" },
  { code: "CAMERA:FOLLOW_TARGET_NO_TRANSFORM", cls: "CameraFollowTargetNoTransformError" },
  { code: "CAMERA:FOLLOW_TARGET_DORMANT", cls: "CameraFollowTargetDormantError" },
  { code: "CAMERA:INVALID_FOLLOW_OPTIONS", cls: "CameraInvalidFollowOptionsError" },
];
const NO_TRANSFORM = "CAMERA:FOLLOW_TARGET_NO_TRANSFORM";
const DORMANT = "CAMERA:FOLLOW_TARGET_DORMANT";

/** The JSDoc of `Camera3DHandle.follow`, its ` * ` prefixes and line wraps turned into spaces. */
function followJsDoc(types: string): string {
  const start = types.indexOf("Follow the 3D transform of an entity");
  expect(
    start,
    "the follow JSDoc starts with `Follow the 3D transform of an entity` in src/types.ts",
  ).toBeGreaterThanOrEqual(0);
  const end = types.indexOf("\n  follow(", start);
  expect(end, "the follow JSDoc is followed by `follow(` in src/types.ts").toBeGreaterThan(start);
  return types
    .slice(start, end)
    .replace(/\n\s*\*\s?/g, " ")
    .replace(/\s+/g, " ");
}

/** The "Throws" list of the `follow` section of an API page, up to the next heading. */
function followThrowsList(page: string, file: string, marker: string): string {
  const section = page.indexOf("#### `follow(targetId, opts?)`");
  expect(section, `the \`follow\` section is in ${file}`).toBeGreaterThanOrEqual(0);
  const list = page.indexOf(marker, section);
  expect(list, `the ${marker} list of the \`follow\` section is in ${file}`).toBeGreaterThan(
    section,
  );
  const next = page.indexOf("\n#", list);
  return page.slice(list, next === -1 ? page.length : next);
}

/** The bullet of `cls` (`code`) in a list, or "" when it has none. */
function bullet(list: string, cls: string, code: string, colon: string, file: string): string {
  const start = list.indexOf(`- \`${cls}\` (\`${code}\`)${colon}`);
  expect(start, `${file} has a bullet \`${cls}\` (\`${code}\`)${colon}`).toBeGreaterThanOrEqual(0);
  if (start < 0) return "";
  const end = list.indexOf("\n", start);
  return list.slice(start, end === -1 ? list.length : end);
}

/** Checks the bullets of every follow error, their order and the claims of the DORMANT bullet. */
function expectFollowBullets(list: string, colon: string, file: string): void {
  const lines = FOLLOW_ERRORS.map(({ cls, code }) => bullet(list, cls, code, colon, file));
  const positions = lines.map((line) => (line === "" ? -1 : list.indexOf(line)));
  expect(
    positions.every((position, index) => index === 0 || position > (positions[index - 1] ?? 0)),
    `${file} lists the follow errors in order: DEAD, NO_TRANSFORM, DORMANT, INVALID_FOLLOW_OPTIONS`,
  ).toBe(true);
  const dormant = lines[2] ?? "";
  expect(
    dormant.includes(`\`${NO_TRANSFORM}\``),
    `the ${DORMANT} bullet of ${file} names \`${NO_TRANSFORM}\` (a released target gets it first)`,
  ).toBe(true);
  expect(
    dormant.includes("`camera:follow-lost`"),
    `the ${DORMANT} bullet of ${file} names \`camera:follow-lost\` (fired the frame after release)`,
  ).toBe(true);
  expect(
    dormant.includes("`dormant`"),
    `the ${DORMANT} bullet of ${file} names the reason \`dormant\` of \`camera:follow-lost\``,
  ).toBe(true);
}

describe("the follow errors are listed where a game developer reads them", () => {
  it("the @throws tags of Camera3DHandle.follow name every follow error and its class", () => {
    const jsDoc = followJsDoc(readText("src/types.ts"));
    for (const { code, cls } of FOLLOW_ERRORS) {
      expect(jsDoc.includes(`\`${code}\``), `${code} in backticks in the follow JSDoc`).toBe(true);
      expect(
        jsDoc.includes(`@throws {${cls}}`),
        `@throws {${cls}} in the follow JSDoc of src/types.ts`,
      ).toBe(true);
    }
    const tags = FOLLOW_ERRORS.map(({ cls }) => jsDoc.indexOf(`@throws {${cls}}`));
    expect(
      tags.every((tag, index) => index === 0 || tag > (tags[index - 1] ?? 0)),
      "the follow JSDoc of src/types.ts has @throws in order: DEAD, NO_TRANSFORM, DORMANT, INVALID",
    ).toBe(true);
    const tagStart = jsDoc.indexOf("@throws {CameraFollowTargetDormantError}");
    const nextTag = jsDoc.indexOf("@throws", tagStart + 1);
    const dormantTag =
      tagStart < 0 ? "" : jsDoc.slice(tagStart, nextTag === -1 ? undefined : nextTag);
    expect(
      dormantTag.includes(`gets \`${NO_TRANSFORM}\` first`),
      `the ${DORMANT} @throws tag says a released target gets \`${NO_TRANSFORM}\` first`,
    ).toBe(true);
  });

  it("the Throws list of docs/api/index.md names every follow error and its class", () => {
    const file = "docs/api/index.md";
    const list = followThrowsList(readText(file), file, "**Throws**");
    expectFollowBullets(list, ":", file);
  });

  it("the Lève list of docs/fr/api/index.md names every follow error and its class", () => {
    const file = "docs/fr/api/index.md";
    const list = followThrowsList(readText(file), file, "**Lève**");
    expectFollowBullets(list, " :", file);
  });
});
