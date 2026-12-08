// What a caller configures a decoder, an issue or a path with, read where it is given.
//
// What a program hands the library as an argument is read as any value the library is handed is
// read (data.ts): by what it holds, running none of the program's code. The type TypeScript gives a
// parameter holds only in TypeScript; at run time an argument is whatever the caller passed, and
// asking it for a method, its length, its iterator, a property or its number runs what it
// defines. So each argument is read through one of the readers here, by its shape, before anything
// else asks it for anything, and what is not of that shape is refused with a `TypeError`.
//
// A name, a symbol, a message or a pattern a caller gives ends up in an issue: as its sentence, its
// metadata or its path. An issue holds only text, sequences of Unicode scalar values, as JSON and
// every Raoh read them; a JavaScript string can hold an unpaired surrogate, which none of them can.
// So a string that is not text is refused where it is given, and not where an input first makes
// an issue of it.

import { GETTER, elementAt, eachOwnProperty, hasHole, inWords, inheritedProperty } from "./data.ts";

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
 * `value`, a string.
 *
 * @throws {TypeError} where it is not a string
 */
export function string(value: unknown, what: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${what} is a string, not ${inWords(value)}`);
  }
  return value;
}

/**
 * `value`, a number, which no conversion of the program's made one.
 *
 * @throws {TypeError} where it is not a number
 */
export function number(value: unknown, what: string): number {
  if (typeof value !== "number") {
    throw new TypeError(`${what} is a number, not ${inWords(value)}`);
  }
  return value;
}

/**
 * The elements of `value`, an array, read by index as the array holds them: no `map`, iterator or
 * getter of the program's runs.
 *
 * @throws {TypeError} where it is not an array, or has a hole or an element that is a getter
 */
export function elements(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${what} is an array, not ${inWords(value)}`);
  }
  // Holes are counted from the keys the array holds, so a sparse array of a vast length is not
  // walked index by index before it is refused.
  if (hasHole(value)) {
    throw new TypeError(`${what} has a hole, a place no element is at`);
  }
  const out: unknown[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const element = elementAt(value, i);
    if (element === GETTER) {
      throw new TypeError(`${what} has a getter at ${i}, which is code and no element`);
    }
    out.push(element);
  }
  return out;
}

/** Each of `values`, an array, as {@link text} reads it. */
export function texts(values: unknown, what: string): string[] {
  return elements(values, what).map((value, i) => text(value, `${what} at ${i}`));
}

/**
 * The option `name` of `options`, an object of options, as it holds it, its own or its class's:
 * `undefined` where it has none.
 *
 * @throws {TypeError} where `options` is no object, or the option is a getter
 */
export function option(options: unknown, name: string, what: string): unknown {
  if (typeof options !== "object" || options === null) {
    throw new TypeError(`${what} is an object, not ${inWords(options)}`);
  }
  const found = inheritedProperty(options, name);
  if (found === GETTER) {
    throw new TypeError(`${what} has a getter as ${name}, which is code and no option`);
  }
  return found;
}

/**
 * The members of `record`, an object, by name in the order `Object.entries` gives them, each as it
 * holds it.
 *
 * @throws {TypeError} where it is no object, or a member is a getter
 */
export function members(record: unknown, what: string): [string, unknown][] {
  if (typeof record !== "object" || record === null) {
    throw new TypeError(`${what} is an object, not ${inWords(record)}`);
  }
  const out: [string, unknown][] = [];
  for (const [name, value] of eachOwnProperty(record)) {
    if (value === GETTER) {
      throw new TypeError(`${what} has a getter as ${name}, which is code and no member`);
    }
    out.push([name, value]);
  }
  return out;
}

/**
 * `value`, a function, which the library calls where the operation says it does and nowhere else.
 *
 * @throws {TypeError} where it is not a function
 */
export function func<F extends Function>(value: unknown, what: string): F {
  if (typeof value !== "function") {
    throw new TypeError(`${what} is a function, not ${inWords(value)}`);
  }
  return value as F;
}

/**
 * `value`, an object of the program's with the methods `names`, each a function it or its class
 * holds as a value: a decoder, an encoder, a resolver of messages. Each method is asked for where
 * the library calls it, as the class says; one a getter computes is code and no method, and is
 * refused here, before it would run.
 *
 * @throws {TypeError} where it is no object, or a method is missing or a getter
 */
export function withMethods<T>(value: unknown, what: string, ...names: string[]): T {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    throw new TypeError(`${what} is an object with ${names.join(" and ")}, not ${inWords(value)}`);
  }
  for (const name of names) {
    const found = inheritedProperty(value, name);
    if (found === GETTER) {
      throw new TypeError(`${what} has a getter as ${name}, which is code and no method`);
    }
    if (typeof found !== "function") {
      throw new TypeError(`${what} has no method ${name}, but ${inWords(found)}`);
    }
  }
  return value as T;
}

/** The sentence given to an operation, where one is. */
export function message(value: unknown): string | undefined {
  return value === undefined ? undefined : text(value, "a message");
}
