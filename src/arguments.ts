// What a caller configures a decoder, an issue or a path with, refused where it is given.
//
// A name, a symbol, a message or a pattern a caller gives ends up in an issue: as its sentence, its
// metadata or its path. An issue holds only text, sequences of Unicode scalar values, as JSON and
// every Raoh read them; a JavaScript string can hold an unpaired surrogate, which none of them can.
// So a string that is not text is refused where it is given, and not where an input first makes
// an issue of it.

import { inWords } from "./data.ts";

/**
 * `value`, a string of Unicode scalar values.
 *
 * @throws {TypeError} where it is not a string, or holds an unpaired surrogate
 */
export function text(value: unknown, what: string): string {
  const given = string(value, what);
  if (!given.isWellFormed()) {
    throw new TypeError(`${what} holds an unpaired surrogate, which is no text`);
  }
  return given;
}

/**
 * `value`, a string: where a string is what an operation reads, a value of any other type is refused
 * before the operation asks anything of it, as asking an object for a method or its text runs code
 * of the program's.
 *
 * @throws {TypeError} where it is not a string
 */
export function string(value: unknown, what: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${what} is a string, not ${inWords(value)}`);
  }
  return value;
}

/** Each of `values`, as {@link text} reads it. */
export function texts(values: readonly unknown[], what: string): string[] {
  return values.map((value, i) => text(value, `${what} at ${i}`));
}

/** The sentence given to an operation, where one is. */
export function message(value: string | undefined): string | undefined {
  return value === undefined ? undefined : text(value, "a message");
}
