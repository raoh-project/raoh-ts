// Values of the value model: how they are compared, ordered and written in a message.

import { Decimal } from "./decimal.ts";
import { Float, compareFloats } from "./float.ts";
import { ofThisCopy } from "./copy.ts";

/**
 * Whether the two are the same value of the value model: floats as `Object.is` compares them (+0
 * and -0 differ, NaN is NaN), a decimal by coefficient and scale, lists element by element, sets
 * and maps in any order.
 */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return Object.is(a, b);
  }
  if (ofThisCopy(a, Decimal, "Decimal")) {
    return ofThisCopy(b, Decimal, "Decimal") && a.equals(b);
  }
  if (ofThisCopy(a, Float, "Float")) {
    return ofThisCopy(b, Float, "Float") && a.width === b.width && Object.is(a.value, b.value);
  }
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  }
  if (a instanceof Set) {
    return b instanceof Set && a.size === b.size && [...a].every((item) => [...b].some((other) => same(item, other)));
  }
  if (a instanceof Map) {
    return (
      b instanceof Map &&
      a.size === b.size &&
      [...a].every(([key, value]) => b.has(key) && same(value, b.get(key)))
    );
  }
  const equals = (a as { equals?: unknown }).equals;
  if (typeof equals === "function") {
    return (equals as (other: unknown) => boolean).call(a, b);
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    return false;
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

/**
 * A key two values share exactly when they are the same value, for the scalars that have one;
 * `undefined` for a value that has to be compared with {@link same}.
 */
export function keyOf(value: unknown): string | undefined {
  switch (typeof value) {
    case "string":
      return `s${value}`;
    case "boolean":
      return value ? "t" : "f";
    case "bigint":
      return `i${value}`;
    case "number":
      return Object.is(value, -0) ? "n-0" : `n${value}`;
    default:
      if (value === null) {
        return "z";
      }
      if (ofThisCopy(value, Decimal, "Decimal")) {
        return `d${value.coefficient}:${value.scale}`;
      }
      if (ofThisCopy(value, Float, "Float")) {
        return `f${value.width}:${Object.is(value.value, -0) ? "-0" : value.value}`;
      }
      return undefined;
  }
}

/** Whether `value` occurs in `values`, compared as the value model compares them. */
export function includesSame(values: readonly unknown[], value: unknown): boolean {
  return values.some((each) => same(each, value));
}

/** -1, 0 or 1 as `a` comes before, with or after `b`, for the values the bounding operations order. */
export function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "string" && typeof b === "string") {
    return compareCodePoints(a, b);
  }
  if (typeof a === "bigint" && typeof b === "bigint") {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (typeof a === "number" && typeof b === "number") {
    return compareFloats(a, b);
  }
  if (ofThisCopy(a, Float, "Float") && ofThisCopy(b, Float, "Float")) {
    return compareFloats(a.value, b.value);
  }
  if (ofThisCopy(a, Decimal, "Decimal") && ofThisCopy(b, Decimal, "Decimal")) {
    return a.compare(b);
  }
  const compare = (a as { compare?: unknown } | null)?.compare;
  if (typeof compare === "function") {
    return (compare as (other: unknown) => number).call(a, b);
  }
  throw new TypeError(`${String(a)} and ${String(b)} have no order`);
}

/** -1, 0 or 1 as `a` comes before, with or after `b` in code point order, which UTF-16 order is not. */
export function compareCodePoints(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const x = a.codePointAt(i) as number;
    const y = b.codePointAt(i) as number;
    if (x !== y) {
      return x < y ? -1 : 1;
    }
    if (x > 0xffff) {
      i += 1;
    }
  }
  return a.length - b.length < 0 ? -1 : a.length > b.length ? 1 : 0;
}

/** The most values one message form writes; past them, the rest of each list, set, map or record is `…`. */
const MESSAGE_FORM_VALUES = 1000;

/** How deep a message form goes into values held in values; a value below it is `…`. */
const MESSAGE_FORM_DEPTH = 16;

/**
 * How a metadata value is written in a message.
 *
 * The specification's message forms are written as it says: a boolean, an integer and a string as
 * they are, a float and a decimal in their message forms, a temporal value as its `toString`
 * writes it, and a list as `[a, b]`. The metadata a decoder of this library holds includes values
 * of types that have no message form there, which a message still writes: a bigint in decimal, a
 * set as a list, a map as `{key: value}` and a record as `{name: value}`, every key and value in
 * its message form.
 *
 * It answers for any value and never throws. A function is `<function>`, a value held in itself
 * `<cycle>`, a value past the depth or the count a message writes `…`, and a value that throws
 * when it is read, as a getter or a proxy may, `<unreadable>`.
 */
export function messageForm(value: unknown): string {
  return form(value, [], { left: MESSAGE_FORM_VALUES });
}

function form(value: unknown, holders: readonly object[], budget: { left: number }): string {
  budget.left -= 1;
  switch (typeof value) {
    case "string":
      return value;
    case "number":
    case "bigint":
    case "boolean":
    case "undefined":
    case "symbol":
      return String(value);
    case "function":
      return "<function>";
  }
  if (value === null) {
    return "null";
  }
  const held = value as object;
  if (holders.includes(held)) {
    return "<cycle>";
  }
  if (holders.length >= MESSAGE_FORM_DEPTH) {
    return "…";
  }
  try {
    const inner = [...holders, held];
    const each = (values: Iterable<unknown>, write: (v: unknown) => string): string[] => {
      const out: string[] = [];
      for (const v of values) {
        if (budget.left <= 0) {
          out.push("…");
          break;
        }
        out.push(write(v));
      }
      return out;
    };
    if (Array.isArray(held)) {
      return `[${each(held, (v) => form(v, inner, budget)).join(", ")}]`;
    }
    if (held instanceof Map) {
      const pairs = each(held, (pair) => {
        const [key, v] = pair as [unknown, unknown];
        return `${form(key, inner, budget)}: ${form(v, inner, budget)}`;
      });
      return `{${pairs.join(", ")}}`;
    }
    const toString = (held as { toString?: unknown }).toString;
    if (typeof toString === "function" && toString !== Object.prototype.toString) {
      return String(held);
    }
    if (Symbol.iterator in held) {
      return `[${each(held as Iterable<unknown>, (v) => form(v, inner, budget)).join(", ")}]`;
    }
    const fields = each(Object.keys(held), (name) =>
      `${String(name)}: ${form((held as Record<string, unknown>)[name as string], inner, budget)}`,
    );
    return `{${fields.join(", ")}}`;
  } catch {
    return "<unreadable>";
  }
}
