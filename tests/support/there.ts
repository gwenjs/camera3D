/** `value`, which this test needs. Throws when it is not there, so the test names the real cause. */
export function there<T>(value: T | null | undefined, what = "the value"): T {
  if (value === null || value === undefined) throw new Error(`${what} is not there`);
  return value;
}
