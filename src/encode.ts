// Encoders: writing a value as JSON.

import { option, text } from "./arguments.ts";
import { inWords } from "./data.ts";

/** A value JSON can carry. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [member: string]: Json };

/** Writes a `T` as JSON. */
export interface Encoder<T> {
  encode(value: T): Json;
}

/** An encoder writing a string as a JSON string. */
export function string(): Encoder<string> {
  return { encode: (value) => value };
}

/** One member of an object encoder: its name, and what it writes for a value. */
export interface Property<T> {
  readonly name: string;
  write(value: T): Json;
}

/** A member `name` holding what `encoder` writes of what `getter` reads of the value. */
export function property<T, P>(name: string, getter: (value: T) => P, encoder: Encoder<P>): Property<T> {
  return { name: text(name, "a property name"), write: (value) => encoder.encode(getter(value)) };
}

/**
 * A member `name` holding what `encoder` writes of what `getter` reads of the value, or of
 * `fallback` where it reads null or undefined.
 */
export function propertyWithDefault<T, P>(
  name: string,
  getter: (value: T) => P | null | undefined,
  encoder: Encoder<P>,
  fallback: P,
): Property<T> {
  return {
    name: text(name, "a property name"),
    write: (value) => {
      const read = getter(value);
      return encoder.encode(read === null || read === undefined ? fallback : read);
    },
  };
}

/**
 * An encoder writing a JSON object with one member per property, in the order declared.
 *
 * @throws {RangeError} where two properties write the same member
 */
export function object<T>(...properties: readonly Property<T>[]): Encoder<T> {
  // Each property's name and writer are read once, here: changing a property afterwards changes
  // nothing the encoder writes.
  const fixed: (readonly [string, (value: T) => Json])[] = [];
  const names = new Set<string>();
  for (const p of properties) {
    const name = text(option(p, "name", "a property"), "a property name");
    if (names.has(name)) {
      throw new RangeError(`two properties write the member ${JSON.stringify(name)}`);
    }
    names.add(name);
    const write = option(p, "write", "a property");
    if (typeof write !== "function") {
      throw new TypeError(`the property ${name} writes with a function, not ${inWords(write)}`);
    }
    fixed.push([name, (value: T) => (write as (this: Property<T>, value: T) => Json).call(p, value)]);
  }
  return {
    encode: (value) => {
      const out: Record<string, Json> = {};
      for (const [name, write] of fixed) {
        Object.defineProperty(out, name, { value: write(value), enumerable: true, writable: true, configurable: true });
      }
      return out;
    },
  };
}
