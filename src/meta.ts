// Values of the value model: how they are compared, ordered and written in a message.
//
// Each reads a value as metadata.ts says what it is, by what it holds (data.ts), and calls no
// method of a value but those of this library's own classes: a value of the program's that is none
// of the model's is the same as itself alone, has no order, and is written as its name.

import { Decimal } from "./decimal.ts";
import { exactlyOf } from "./copy.ts";
import { GETTER, elementAt, entriesOf, inWords, nameOf, ownProperties } from "./data.ts";
import { Float, compareFloats } from "./float.ts";
import type { Issues } from "./issue.ts";
import { lexemeText, metaKindOf, setMembers } from "./metadata.ts";
import type { Temporal } from "./temporal.ts";

/**
 * Whether the two are the same value of the value model: floats as `Object.is` compares them (+0
 * and -0 differ, NaN is NaN), a decimal by coefficient and scale, a temporal value as its class
 * compares it, lists element by element, sets and maps in any order, and records of the same
 * prototype member by member. Any other value is the same as itself alone: what the program's code
 * would say of it, by an `equals` or otherwise, is not asked.
 */
export function same(a: unknown, b: unknown): boolean {
  const kind = metaKindOf(a);
  if (kind === undefined || kind !== metaKindOf(b)) {
    return Object.is(a, b);
  }
  switch (kind) {
    case "float":
      return (a as Float).width === (b as Float).width && Object.is((a as Float).value, (b as Float).value);
    case "decimal":
      return (a as Decimal).equals(b as Decimal);
    case "lexeme":
      return lexemeText(a as object) === lexemeText(b as object);
    case "temporal":
      return (a as Temporal).equals(b);
    case "list": {
      const x = a as readonly unknown[];
      const y = b as readonly unknown[];
      return x.length === y.length
        && Array.from({ length: x.length }, (_, i) => i).every((i) => sameData(elementAt(x, i), elementAt(y, i)));
    }
    case "set": {
      const x = setMembers(a as object);
      const y = setMembers(b as object);
      return x.length === y.length && x.every((member) => y.some((other) => same(member, other)));
    }
    case "map": {
      const x = entriesOf(a as ReadonlyMap<unknown, unknown>);
      const y = entriesOf(b as ReadonlyMap<unknown, unknown>);
      return x.length === y.length
        && x.every(([key, value]) => y.some(([otherKey, other]) => same(key, otherKey) && same(value, other)));
    }
    case "record": {
      if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
        return false;
      }
      const x = ownProperties(a as object);
      const y = new Map(ownProperties(b as object));
      return x.length === y.size && x.every(([name, value]) => y.has(name) && sameData(value, y.get(name)));
    }
    default:
      return Object.is(a, b);
  }
}

/** {@link same}, where a getter, which holds no value, is the same as nothing. */
function sameData(a: unknown, b: unknown): boolean {
  return a !== GETTER && b !== GETTER && same(a, b);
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
      if (exactlyOf(value, Decimal, "Decimal")) {
        return `d${value.coefficient}:${value.scale}`;
      }
      if (exactlyOf(value, Float, "Float")) {
        return `f${value.width}:${Object.is(value.value, -0) ? "-0" : value.value}`;
      }
      return undefined;
  }
}

/** Whether `value` occurs in `values`, compared as the value model compares them. */
export function includesSame(values: readonly unknown[], value: unknown): boolean {
  return values.some((each) => same(each, value));
}

/**
 * -1, 0 or 1 as `a` comes before, with or after `b`, for the values the bounding operations order:
 * strings, integers, floats, decimals, and temporal values of one class.
 *
 * @throws {TypeError} for values that have no order between them
 */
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
  const kind = metaKindOf(a);
  if (kind !== undefined && kind === metaKindOf(b)) {
    switch (kind) {
      case "float":
        return compareFloats((a as Float).value, (b as Float).value);
      case "decimal":
        return (a as Decimal).compare(b as Decimal);
      case "temporal":
        return (a as { compare(other: unknown): number }).compare(b);
    }
  }
  throw new TypeError(`${inWords(a)} and ${inWords(b)} have no order`);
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
 * set as a list, a map as `{key: value}`, a record as `{name: value}`, and the issues of a
 * `one_of_failed` as their paths and codes, every part in its message form.
 *
 * It answers for any value and runs no code of the program's, so it writes what is not a value of
 * the model by its name, `<Date>` or `<function>`, and a property that is a getter as `<getter>`. A
 * value held in itself is `<cycle>`, and a value past the depth or the count a message writes `…`.
 * It throws only where a `Proxy` it reads through throws (data.ts).
 */
export function messageForm(value: unknown): string {
  return form(value, [], { left: MESSAGE_FORM_VALUES });
}

function form(value: unknown, holders: readonly object[], budget: { left: number }): string {
  budget.left -= 1;
  const kind = metaKindOf(value);
  switch (kind) {
    case undefined:
      return value === GETTER ? "<getter>" : `<${nameOf(value)}>`;
    case "absent":
      return "undefined";
    case "null":
      return "null";
    case "boolean":
    case "number":
    case "bigint":
      return String(value);
    case "string":
      return value as string;
    case "float":
    case "decimal":
    case "temporal":
      return (value as Float | Decimal | Temporal).toString();
    case "lexeme":
      return lexemeText(value as object);
    case "issues":
      return `[${(value as Issues).list.map((issue) => issue.path.isRoot ? issue.code : `${issue.path.toString()} ${issue.code}`).join(", ")}]`;
  }
  const held = value as object;
  if (holders.includes(held)) {
    return "<cycle>";
  }
  if (holders.length >= MESSAGE_FORM_DEPTH) {
    return "…";
  }
  const inner = [...holders, held];
  const each = <V>(values: readonly V[], write: (v: V) => string): string => {
    const out: string[] = [];
    for (const v of values) {
      if (budget.left <= 0) {
        out.push("…");
        break;
      }
      out.push(write(v));
    }
    return out.join(", ");
  };
  switch (kind) {
    case "list": {
      const list = held as readonly unknown[];
      return `[${each(Array.from({ length: list.length }, (_, i) => i), (i) => form(elementAt(list, i), inner, budget))}]`;
    }
    case "set":
      return `[${each(setMembers(held), (v) => form(v, inner, budget))}]`;
    case "map":
      return `{${each(entriesOf(held as ReadonlyMap<unknown, unknown>), ([key, v]) => `${form(key, inner, budget)}: ${form(v, inner, budget)}`)}}`;
    case "record":
      return `{${each(ownProperties(held), ([name, v]) => `${name}: ${form(v, inner, budget)}`)}}`;
  }
}
