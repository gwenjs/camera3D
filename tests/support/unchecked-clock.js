// Plain JS on purpose: a JS caller reaches `use3DCamera` and `getCamera3dHandle` with a `clock` the
// type refuses, and the check must answer with its own error.
/** Hands `value` back, typed `never` by the `.d.ts`. */
export function invalidClock(value) {
  return value;
}
