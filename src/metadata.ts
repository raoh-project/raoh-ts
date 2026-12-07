// The values an issue's metadata holds, defined once.
//
// They are the values of the specification's value model as this library holds them: null, a
// boolean, a string of text, a JavaScript number, a bigint, a `Float`, a `Decimal`, a number as it
// is written (a `JsonNumber`, or one `JSON.rawJSON` made), the five temporal values, and the issues
// a `one_of_failed` lists; lists, sets and records of these; and `undefined` for a value that is
// absent. Each value of one of this library's classes is one its constructor made (copy.ts).
//
// An issue holds them in a form of its own, which nothing outside this module makes and nothing
// can change: a list is a frozen array, a set a `ValueSet`, and a record a frozen plain object.
// The specification's map is from strings to values, which is what a record is in JavaScript, so a
// `Map` of text keys is held as a record. Nothing an issue holds holds itself.
//
// Two operations make that form, and both read a value by what it holds (data.ts), running no
// code of the program's. `admitted` takes the metadata a caller gives an issue, and refuses
// whatever is not such a value: a function, a `Date`, an instance of a class of the program's, a
// getter, a value that holds itself. `described` takes a value a decoder gave, which a function the
// program handed the decoder may have made anything, and names in text each part that is not such
// a value. What either made is taken as it is by both, and not read again: a value is checked once,
// where it comes into an issue, and the message and the JSON of the issue read only that form.

import { anotherCopys, isExactly } from "./copy.ts";
import { GETTER, eachEntryOf, eachMemberOf, eachOwnProperty, elementAt, holds, isPlainObject, membersOfSet, nameOf } from "./data.ts";
import { Decimal } from "./decimal.ts";
import { Float } from "./float.ts";
import { JsonNumber, rawNumberOf } from "./input.ts";
import { Issues, heldIssues } from "./issue.ts";
import { ValueSet, valueSetMembers } from "./set.ts";
import { isTemporal } from "./temporal.ts";

/**
 * Which value of the model a value is, by how it is held: `map` and `record` are both the model's
 * map, one held as a `Map` and the other as a plain object.
 */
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

/** How many levels of a value not yet held `admitted` and `described` read. */
const DEPTH = 1000;

/** Every list, set and record `admitted` or `described` made, which both take as they are. */
const held = new WeakSet<object>();

/**
 * Which value of the model `value` is held as, or `undefined` where it is none: a value of the
 * program's, an object whose class is not `Object`, a function, a symbol. A list, a set, a map or a
 * record is told by how it is held, not by what it holds; what it holds is for each reader to read.
 */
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
  if (isExactly(value, Float)) {
    return "float";
  }
  if (isExactly(value, Decimal)) {
    return "decimal";
  }
  if (isExactly(value, JsonNumber) || rawNumberOf(value) !== undefined) {
    return "lexeme";
  }
  if (isTemporal(value)) {
    return "temporal";
  }
  if (isExactly(value, Issues)) {
    return "issues";
  }
  if (isExactly(value, ValueSet) || value instanceof Set) {
    return "set";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  if (value instanceof Map) {
    return "map";
  }
  return isPlainObject(value) ? "record" : undefined;
}

/** Whether a value of `kind` holds other values. */
export function holdsOthers(kind: MetaKind): kind is "list" | "set" | "map" | "record" {
  return kind === "list" || kind === "set" || kind === "map" || kind === "record";
}

/** The text of a number held as it is written. */
export function lexemeText(value: object): string {
  return isExactly(value, JsonNumber) ? value.lexeme : (rawNumberOf(value) as string);
}

/** The members of a set, in order, all at once. */
export function setMembers(value: object): readonly unknown[] {
  return isExactly(value, ValueSet) ? valueSetMembers(value) : membersOfSet(value as ReadonlySet<unknown>);
}

/** The members of a set, in order, one at a time. */
export function eachSetMember(value: object): Iterable<unknown> {
  return isExactly(value, ValueSet) ? valueSetMembers(value) : eachMemberOf(value as ReadonlySet<unknown>);
}

/**
 * The members of a map or a record, one at a time, a member that is a getter as
 * {@link GETTER}; a key of a `Map` is whatever the map holds.
 */
export function eachMember(value: object, kind: "map" | "record"): Iterable<readonly [unknown, unknown]> {
  return kind === "map" ? eachEntryOf(value as ReadonlyMap<unknown, unknown>) : eachOwnProperty(value);
}

/** Whether `value` is a list, set or record an issue's metadata holds. */
export function isHeld(value: unknown): boolean {
  return typeof value === "object" && value !== null && held.has(value);
}

/**
 * `meta` as an issue holds it: a frozen copy of each value it names, made once. Metadata this
 * module made already is taken as it is.
 *
 * @throws {TypeError} where `meta` is no record, or a value in it is none an issue's metadata
 *   holds, holds itself, nests deeper than 1000 levels not held yet, or is reached through a getter
 */
export function admitted(meta: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const kind = metaKindOf(meta);
  if (kind !== "record" && kind !== "map") {
    throw new TypeError(`an issue's metadata is a record of named values, not a ${nameOf(meta)}`);
  }
  return new Reading("admit").read(meta, "an issue's metadata") as Readonly<Record<string, unknown>>;
}

/**
 * `value`, a value a decoder gave, as an issue's metadata holds it: each part that is a value of
 * the model as it is, and each other part named in text. A part that is no value of the model is
 * named as JavaScript names it (`Date`, `function`, `Point`); a getter is named `getter`; a list,
 * set, map or record met again inside itself, or more than 1000 levels down, by its name; a string
 * with an unpaired surrogate, a record with a member name that has one, and a `Map` with a key that
 * is no text, by what each is. It never throws, and what it gives an issue takes as it is.
 */
export function described(value: unknown): unknown {
  return new Reading("describe").read(value, "a value");
}

/**
 * `value`, a value a decoder is configured with and lists in its issues, as an issue holds it,
 * read where the decoder is made: what an issue would refuse is refused there, and not where an
 * input first makes the issue.
 *
 * @throws {TypeError} as {@link admitted} does, `what` naming the value
 */
export function admittedValue(value: unknown, what: string): unknown {
  return new Reading("admit").read(value, what);
}

/**
 * `value` as a decoder keeps a value it is configured with: a frozen copy, the one an issue holds,
 * where it is a value an issue's metadata holds, so that changing it afterwards changes nothing
 * the decoder does or says; and otherwise `value` itself, a value of the program's that the
 * program says what it is the same as.
 */
export function fixed<T>(value: T): T {
  try {
    return new Reading("try").read(value, "a value") as T;
  } catch (e) {
    if (e === REFUSED) {
      return value;
    }
    throw e;
  }
}

/** What a reading that only tries throws back where a value is none an issue holds. */
const REFUSED: unique symbol = Symbol("refused");

const NO_TEXT = "string with an unpaired surrogate";

/**
 * One reading of a value into the form an issue holds: one that admits, refusing with a
 * `TypeError` what is not a value of the model; one that describes, naming it; or one that only
 * tries, and gives up at the first. A value reached twice is copied once, so a value that holds
 * another in many places is read in time that grows with it, and not with the number of ways down.
 */
class Reading {
  readonly #mode: "admit" | "describe" | "try";
  readonly #copies = new Map<object, unknown>();
  readonly #path = new Set<object>();

  constructor(mode: "admit" | "describe" | "try") {
    this.#mode = mode;
  }

  read(value: unknown, what: string): unknown {
    if (value === GETTER) {
      return this.#refuse(`${what} is a getter, which is code and no value an issue's metadata holds`, "getter");
    }
    const kind = metaKindOf(value);
    if (kind === undefined) {
      const elsewhere = anotherCopys(value);
      return this.#refuse(
        elsewhere === undefined
          ? `${what} is a ${nameOf(value)}, which an issue's metadata does not hold`
          : `${what} is ${elsewhere}: a library built on Raoh and the application using it have to share one`,
        nameOf(value),
      );
    }
    if (typeof value === "string") {
      return value.isWellFormed() ? value : this.#refuse(`${what} holds an unpaired surrogate, which is no text`, NO_TEXT);
    }
    if (kind === "issues") {
      return heldIssues(value as Issues);
    }
    if (!holdsOthers(kind)) {
      return value;
    }
    const container = value as object;
    if (held.has(container)) {
      return container;
    }
    if (this.#copies.has(container)) {
      return this.#copies.get(container);
    }
    if (this.#path.has(container)) {
      return this.#refuse(`${what} holds itself, which no copy of it can`, nameOf(container));
    }
    if (this.#path.size >= DEPTH) {
      return this.#refuse(`${what} nests deeper than ${DEPTH}`, nameOf(container));
    }
    this.#path.add(container);
    let copy: unknown;
    try {
      copy = this.#copy(container, kind, what);
    } finally {
      this.#path.delete(container);
    }
    if (typeof copy === "object" && copy !== null) {
      held.add(copy);
    }
    this.#copies.set(container, copy);
    return copy;
  }

  /** A reading that admits throws `refusal`, one that tries gives up, and one that describes gives `name`. */
  #refuse(refusal: string, name: string): string {
    switch (this.#mode) {
      case "admit":
        throw new TypeError(refusal);
      case "try":
        throw REFUSED;
      case "describe":
        return name;
    }
  }

  #copy(container: object, kind: "list" | "set" | "map" | "record", what: string): unknown {
    switch (kind) {
      case "list": {
        const list = container as readonly unknown[];
        const out: unknown[] = [];
        for (let i = 0; i < list.length; i += 1) {
          if (!holds(list, i) && this.#mode !== "describe") {
            return this.#refuse(`${what} is a list with no element at ${i}`, nameOf(list));
          }
          out.push(this.read(elementAt(list, i), `${what} at ${i}`));
        }
        return Object.freeze(out);
      }
      case "set": {
        const members: unknown[] = [];
        for (const member of eachSetMember(container)) {
          members.push(this.read(member, `a member of ${what}`));
        }
        return ValueSet.of(members);
      }
      case "map":
      case "record": {
        const out: Record<string, unknown> = {};
        for (const [name, each] of eachMember(container, kind)) {
          if (typeof name !== "string") {
            return this.#refuse(`${what} has the key ${nameOf(name)}, and a map an issue holds has text keys`, nameOf(container));
          }
          if (!name.isWellFormed()) {
            return this.#refuse(
              `a member name of ${what} holds an unpaired surrogate, which is no text`,
              `${nameOf(container)} with a member name that is no text`,
            );
          }
          Object.defineProperty(out, name, { value: this.read(each, `${what} ${name}`), enumerable: true });
        }
        return Object.freeze(out);
      }
    }
  }
}
