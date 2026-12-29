import { GwenError } from "@gwenjs/schema";
import type { Bounds, Box } from "./types.js";

/** An error of this package: its page is in the docs of camera3D. */
class Camera3DError extends GwenError {
  static readonly docsBase = "https://gwenjs.github.io/camera3D";
}

/** A box has at least one of its fields: from a data file, one can be missing. */
function isBox(bounds: Bounds): bounds is Box {
  return (
    bounds.x !== undefined ||
    bounds.y !== undefined ||
    bounds.z !== undefined ||
    bounds.width !== undefined ||
    bounds.height !== undefined ||
    bounds.depth !== undefined
  );
}

/** The six sides of `bounds`. A side left out is open. */
function sidesOf(bounds: Bounds) {
  if (isBox(bounds)) {
    const { x, y, z, width, height, depth } = bounds;
    return { minX: x, maxX: x + width, minY: y, maxY: y + height, minZ: z, maxZ: z + depth };
  }
  return {
    minX: bounds.minX ?? -Infinity,
    maxX: bounds.maxX ?? Infinity,
    minY: bounds.minY ?? -Infinity,
    maxY: bounds.maxY ?? Infinity,
    minZ: bounds.minZ ?? -Infinity,
    maxZ: bounds.maxZ ?? Infinity,
  };
}

type Call = "use3DCamera" | "getCamera3dHandle" | "setBounds";

/** A side, its value, and for a box how it is computed: `y + height`, and the numbers of that sum. */
type Row = readonly [side: string, value: number, sum: string, terms: readonly number[]];

function rowsOf(bounds: Bounds, sides: ReturnType<typeof sidesOf>): Row[] {
  if (!isBox(bounds)) return Object.entries(sides).map(([side, at]) => [side, at, "", [at]]);
  const { x, y, z, width, height, depth } = bounds;
  return [
    ["minX", sides.minX, "x", [x]],
    ["maxX", sides.maxX, "x + width", [x, width]],
    ["minY", sides.minY, "y", [y]],
    ["maxY", sides.maxY, "y + height", [y, height]],
    ["minZ", sides.minZ, "z", [z]],
    ["maxZ", sides.maxZ, "z + depth", [z, depth]],
  ];
}

/**
 * NaN, a minimum of Infinity or a maximum of -Infinity, once stored as `f32`: the camera has no place
 * to be. A data file can also hold a `null`, which a sum reads as 0, or a text.
 */
function isNoPlace([side, value, , terms]: Row): boolean {
  if (terms.some((term) => typeof term !== "number")) return true;
  const stored = Math.fround(value);
  return side.startsWith("min") ? !(stored < Infinity) : !(stored > -Infinity);
}

/** A text from a data file keeps its quotes: `"0"` is not 0. */
const show = (value: unknown) => (typeof value === "string" ? `"${value}"` : String(value));

/** Dev: refuses such a side. It puts the camera on NaN, and removing the bounds does not help. */
function refuseNoPlace(bounds: Bounds, sides: ReturnType<typeof sidesOf>, call: Call): void {
  const rows = rowsOf(bounds, sides);
  const wrong = rows.find(isNoPlace);
  if (wrong === undefined) return;
  const [side, value, sum, terms] = wrong;
  const what = `${side} is ${show(value)}${sum && `: ${sum} is ${terms.map(show).join(" + ")}`}`;
  // The line to write: no open side, and a mark where a number is missing.
  const fields: string[] = [];
  for (const row of rows) {
    if (isNoPlace(row)) fields.push(`${row[0]}: <number>`);
    else if (Number.isFinite(Math.fround(row[1]))) fields.push(`${row[0]}: ${row[1]}`);
  }
  if (bounds.holds !== undefined) fields.push(`holds: "${bounds.holds}"`);
  const line = `{ ${fields.join(", ")} }`;
  const code = call === "setBounds" ? `setBounds(${line})` : `bounds: ${line}`;
  throw new Camera3DError("CAMERA3D:INVALID_BOUNDS", `${what}.`, {
    composable: call,
    hint: `Write ${code}. A side left out is open.`,
  });
}

/**
 * The `CameraBounds` of `bounds`. Each side and `holds` are always written: `addComponent` keeps a
 * field that it does not get, and bounds with no `holds` hold the view of an orthographic camera.
 *
 * @throws {GwenError} `CAMERA3D:INVALID_BOUNDS` in dev for a side that is not a number, or infinite on the wrong end.
 */
export function cameraBoundsOf(bounds: Bounds, call: Call) {
  const sides = sidesOf(bounds);
  if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true) refuseNoPlace(bounds, sides, call);
  return { ...sides, holds: bounds.holds === "center" ? 1 : 0 };
}
