// The values an issue's metadata holds, defined once.
//
// They are the values of the specification's value model as this library holds them: null, a
// boolean, a string, a JavaScript number, a bigint, a `Float`, a `Decimal`, a number as it is
// written (a `JsonNumber`, or one `JSON.rawJSON` made), the five temporal values, and the issues a
// `one_of_failed` lists; lists, sets, maps and records of these; and `undefined` for a value that is
// absent. A list is an array, a set a `ValueSet` or a `Set`, a map a `Map`, and a record an object
// whose data are its own properties, as the input model reads one. Nothing else is: not a function
// or a symbol, not a `Date`, and not an object with a getter or one whose class computes its tag,
// which are code of the program's (data.ts).
//
// An issue admits its metadata when it is made: it holds a copy, fixed, of what it was handed, and
// refuses anything else, or a value that holds itself. A decoder that puts what it decoded into an
// issue describes it first: what a function given to a decoder made is the program's, and where it
// is no such value it is held as its name. So everything that reads metadata — a message, the
// JSON, a comparison — reads values of this model alone, and runs no code of the program's.

import { text } from "./arguments.ts";
import { Decimal } from "./decimal.ts";
import { GETTER, elementAt, entriesOf, holds, isRecord, membersOfSet, nameOf, ownProperties } from "./data.ts";
import { Float } from "./float.ts";
import { JsonNumber, rawNumberOf } from "./input.ts";
import { Issues } from "./issue.ts";
import { ValueSet } from "./set.ts";
import { isTemporal } from "./temporal.ts";
import { exactlyOf } from "./copy.ts";

/** Which of the values metadata holds a value is. */
export type MetaKind =
  | "absent"
  | "null"
  | "boolean"
  | "string"
  | "number"
  | "bigint"
  | "float"
  | "decimal"
  | "lexeme"
  | "temporal"
  | "issues"
  | "list"
  | "set"
  | "map"
  | "record";

/** How deep metadata may nest. */
const DEPTH = 1000;

/** Which of the values metadata holds `value` is, or `undefined` where it is none of them. */
export function metaKindOf(value: unknown): MetaKind | undefined {
  switch (typeof value) {
    case "undefined":
      return "absent";
    case "boolean":
      return "boolean";
    case "string":
      return "string";
    case "number":
      return "number";
    case "bigint":
      return "bigint";
    case "object":
      break;
    default:
      return undefined;
  }
  if (value === null) {
    return "null";
  }
  if (exactlyOf(value, Float, "Float")) {
    return "float";
  }
  if (exactlyOf(value, Decimal, "Decimal")) {
    return "decimal";
  }
  if (exactlyOf(value, JsonNumber, "JsonNumber") || rawNumberOf(value) !== undefined) {
    return "lexeme";
  }
  if (isTemporal(value)) {
    return "temporal";
  }
  if (exactlyOf(value, Issues, "Issues")) {
    return "issues";
  }
  if (exactlyOf(value, ValueSet, "ValueSet") || value instanceof Set) {
    return "set";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  if (value instanceof Map) {
    return "map";
  }
  return isRecord(value) ? "record" : undefined;
}

/** The text of a number held as it is written. */
export function lexemeText(value: JsonNumber | object): string {
  return exactlyOf(value, JsonNumber, "JsonNumber") ? value.lexeme : (rawNumberOf(value) as string);
}

/** The members of a set metadata holds, in order. */
export function setMembers(value: object): readonly unknown[] {
  return exactlyOf(value, ValueSet, "ValueSet") ? value.values() : membersOfSet(value as ReadonlySet<unknown>);
}

/**
 * `meta` as an issue holds it: a copy, fixed, of each value it names.
 *
 * @throws {TypeError} where a value is none an issue's metadata holds, holds itself, nests deeper
 *   than 1000, or is reached through a getter
 */
export function admitted(meta: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return admit(meta, "an issue's metadata", []) as Readonly<Record<string, unknown>>;
}

function admit(value: unknown, what: string, holders: readonly object[]): unknown {
  const kind = metaKindOf(value);
  if (kind === undefined) {
    throw new TypeError(`${what} is a ${nameOf(value)}, which an issue's metadata does not hold`);
  }
  if (typeof value === "string") {
    return text(value, what);
  }
  if (kind !== "list" && kind !== "set" && kind !== "map" && kind !== "record") {
    return value;
  }
  const held = value as object;
  if (holders.includes(held)) {
    throw new TypeError(`${what} holds itself, which no copy of it can`);
  }
  if (holders.length >= DEPTH) {
    throw new TypeError(`${what} nests deeper than ${DEPTH}`);
  }
  const inner = [...holders, held];
  switch (kind) {
    case "list": {
      const list = held as readonly unknown[];
      const out: unknown[] = [];
      for (let i = 0; i < list.length; i += 1) {
        if (!holds(list, i)) {
          throw new TypeError(`${what} is a list with no element at ${i}`);
        }
        out.push(admit(readable(elementAt(list, i), `${what} at ${i}`), `${what} at ${i}`, inner));
      }
      return Object.freeze(out);
    }
    case "set": {
      const members = setMembers(held).map((member) => admit(member, `a member of ${what}`, inner));
      return exactlyOf(held, ValueSet, "ValueSet") ? ValueSet.of(members) : new Set(members);
    }
    case "map":
      return new Map(entriesOf(held as ReadonlyMap<unknown, unknown>).map(([key, each]) =>
        [admit(key, `a key of ${what}`, inner), admit(each, `${what} at a key`, inner)]));
    default: {
      const out: Record<string, unknown> = {};
      for (const [name, each] of ownProperties(held)) {
        text(name, `a member name of ${what}`);
        Object.defineProperty(out, name, {
          value: admit(readable(each, `${what} ${name}`), `${what} ${name}`, inner),
          enumerable: true,
        });
      }
      return Object.freeze(out);
    }
  }
}

const NO_TEXT = "string with an unpaired surrogate";

function readable(value: unknown, what: string): unknown {
  if (value === GETTER) {
    throw new TypeError(`${what} is a getter, which is code and no value an issue's metadata holds`);
  }
  return value;
}

/**
 * `value`, a value a decoder gave, as metadata holds it: itself where it is a value of the model,
 * each part described in turn where it holds others, and otherwise its name in JavaScript's words
 * (`Date`, `function`), as a decoder names the kind of an input outside the model. A getter is
 * named `getter`, and a value held in itself, or deeper than 1000, by its name. A string with an
 * unpaired surrogate, and a record with a member name that has one, are named too: an issue holds
 * only text.
 */
export function described(value: unknown): unknown {
  return describe(value, []);
}

function describe(value: unknown, holders: readonly object[]): unknown {
  if (value === GETTER) {
    return "getter";
  }
  const kind = metaKindOf(value);
  if (kind === undefined) {
    return nameOf(value);
  }
  if (typeof value === "string") {
    return value.isWellFormed() ? value : NO_TEXT;
  }
  if (kind !== "list" && kind !== "set" && kind !== "map" && kind !== "record") {
    return value;
  }
  const held = value as object;
  if (holders.includes(held) || holders.length >= DEPTH) {
    return nameOf(held);
  }
  if (kind === "record" && ownProperties(held).some(([name]) => !name.isWellFormed())) {
    return "Object with a member name that is no text";
  }
  const inner = [...holders, held];
  switch (kind) {
    case "list": {
      const list = held as readonly unknown[];
      return Array.from({ length: list.length }, (_, i) => describe(elementAt(list, i), inner));
    }
    case "set": {
      const members = setMembers(held).map((member) => describe(member, inner));
      return exactlyOf(held, ValueSet, "ValueSet") ? ValueSet.of(members) : new Set(members);
    }
    case "map":
      return new Map(entriesOf(held as ReadonlyMap<unknown, unknown>).map(([key, each]) =>
        [describe(key, inner), describe(each, inner)]));
    default: {
      const out: Record<string, unknown> = {};
      for (const [name, each] of ownProperties(held)) {
        Object.defineProperty(out, name, { value: describe(each, inner), enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
  }
}
