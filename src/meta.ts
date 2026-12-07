// Values of the value model: how they are compared, ordered and written in a message.
//
// Each tells what a value is as metadata.ts does, by how it is held (data.ts). Comparing and
// writing are different questions, and each has its own answer for a value outside the model:
// comparing asks what the program says its values mean, and writing asks nothing of the program.

import { Decimal } from "./decimal.ts";
import { GETTER, elementAt, hasHole, inWords, nameOf } from "./data.ts";
import { Float, compareFloats } from "./float.ts";
import { type Issues, issuesOf } from "./issue.ts";
import { type MetaKind, eachMember, eachSetMember, holdsOthers, lexemeText, metaKindOf, setMembers } from "./metadata.ts";
import { ValueSet } from "./set.ts";
import type { Temporal } from "./temporal.ts";
import { carriesLibraryTag, isExactly, isMade } from "./copy.ts";

/** How deep a value can nest and still be a value of the model, as metadata.ts reads one. */
const DEPTH = 1000;

/**
 * Whether the two are the same value.
 *
 * Two values of the model are the same as the model says: floats as `Object.is` compares them
 * (+0 and -0 differ, NaN is NaN), a decimal by coefficient and scale, a temporal value as its
 * class compares it, a list element by element, a set by its members, each counted once however
 * often a JavaScript `Set` holds values that are the same, and a map, whether a `Map` of text keys
 * or a plain object, by its members in any order.
 *
 * A value outside the model is the same as another as the program says: an instance of a class
 * with an `equals` method is the same as what that method accepts, and any other value is the
 * same as itself alone. A list, set, map or record that holds itself, or nests deeper than 1000,
 * is outside the model too, and the same as itself alone; so is a list with a hole or a getter, a
 * record with a getter, and a `Map` with a key that is not a string.
 *
 * It is an equivalence, and it ends, wherever the `equals` methods it asks keep the contract an
 * `equals` keeps in Java: each is reflexive, symmetric and transitive, gives the same answer for
 * values that have not changed, ends, and changes nothing. A comparison runs the program's `equals`
 * and nothing else of the program's, and relies on that contract; what it is given otherwise, it
 * does not rely on.
 */
export function same(a: unknown, b: unknown): boolean {
  return new Comparison().same(a, b);
}

/** Whether `value` occurs in `values`, compared as {@link same} compares them. */
export function includesSame(values: readonly unknown[], value: unknown): boolean {
  const comparison = new Comparison();
  return values.some((each) => comparison.same(each, value));
}

declare const COMPARAND: unique symbol;

/**
 * A value as a decoder keeps one it compares with: what {@link comparand} made of it, which only
 * {@link same} and {@link includesSame} read. It is no value of the type it was made from.
 */
export type Comparand = { readonly [COMPARAND]: true };

/**
 * `value` as {@link same} compares it, fixed now: {@link same} gives for it and any other value what
 * it gives for `value` and that value as `value` is now, however `value` changes afterwards. Each
 * list, set, map and record of the model in it is copied; each value outside the model is held as it
 * is, as a value the program says what it is the same as, and whose `equals` keeps the contract
 * {@link same} relies on; and a list, set, map or record outside the model, compared as itself
 * alone, is held as it is too, which changing it does not change.
 */
export function comparand(value: unknown): Comparand {
  return new Comparison().comparand(value) as Comparand;
}

/**
 * One run of comparisons, which remembers what it found of each value it read: whether it is in
 * the model, and which pairs are the same. Whether a value is in the model is decided before any
 * part of it is compared, so a comparison of two values of the model walks two finite trees, and
 * one of a value outside it compares nothing inside it.
 *
 * What it remembers holds while the values do not change. Nothing of the library's changes them,
 * and an `equals` it asks keeps the contract {@link same} relies on, so they do not during one run.
 */
export class Comparison {
  /** The height of each list, set, map and record read: `OUTSIDE` for one outside the model. */
  readonly #heights = new Map<object, number>();
  /** The pairs of values of the model found to be the same. */
  readonly #sameAs = new Map<object, Set<object>>();

  same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
      return true;
    }
    const kind = this.#kind(a);
    const other = this.#kind(b);
    if (kind === undefined || other === undefined) {
      return kind === undefined && other === undefined && outsideSame(a, b);
    }
    if (kind !== other && !(isMembers(kind) && isMembers(other))) {
      return false;
    }
    switch (kind) {
      case "float":
        return (a as Float).width === (b as Float).width && Object.is((a as Float).value, (b as Float).value);
      case "decimal":
        return (a as Decimal).coefficient === (b as Decimal).coefficient && (a as Decimal).scale === (b as Decimal).scale;
      case "lexeme":
        return lexemeText(a as object) === lexemeText(b as object);
      case "temporal":
        return (a as Temporal).equals(b);
      case "list":
      case "set":
      case "map":
      case "record":
        return this.#sameHolders(a as object, b as object, kind, other);
      default:
        // A scalar is the same only as itself, which Object.is said it is not; issues are the
        // same only as themselves.
        return false;
    }
  }

  /** `value` as {@link comparand} fixes it, read through what this run found of it. */
  comparand(value: unknown): unknown {
    const kind = this.#kind(value);
    if (kind === undefined || !holdsOthers(kind)) {
      return value;
    }
    const held = value as object;
    switch (kind) {
      case "list": {
        const list = held as readonly unknown[];
        return Object.freeze(Array.from({ length: list.length }, (_, i) => this.comparand(elementAt(list, i))));
      }
      case "set":
        return ValueSet.of(setMembers(held).map((member) => this.comparand(member)));
      default: {
        const out: Record<string, unknown> = {};
        for (const [name, each] of eachMember(held, kind)) {
          Object.defineProperty(out, name as string, { value: this.comparand(each), enumerable: true });
        }
        return Object.freeze(out);
      }
    }
  }

  #sameHolders(a: object, b: object, kind: MetaKind, other: MetaKind): boolean {
    if (this.#sameAs.get(a)?.has(b) === true) {
      return true;
    }
    let found: boolean;
    switch (kind) {
      case "list": {
        const x = a as readonly unknown[];
        const y = b as readonly unknown[];
        found = x.length === y.length;
        for (let i = 0; found && i < x.length; i += 1) {
          found = this.same(elementAt(x, i), elementAt(y, i));
        }
        break;
      }
      case "set": {
        const x = this.#distinct(setMembers(a));
        const y = this.#distinct(setMembers(b));
        found = x.length === y.length && x.every((member) => y.some((each) => this.same(member, each)));
        break;
      }
      default: {
        const x = [...eachMember(a, kind as "map" | "record")];
        const y = new Map(eachMember(b, other as "map" | "record"));
        found = x.length === y.size && x.every(([name, value]) => y.has(name) && this.same(value, y.get(name)));
      }
    }
    if (found) {
      this.#remember(a, b);
      this.#remember(b, a);
    }
    return found;
  }

  #remember(a: object, b: object): void {
    let known = this.#sameAs.get(a);
    if (known === undefined) {
      known = new Set();
      this.#sameAs.set(a, known);
    }
    known.add(b);
  }

  /** `members` with each kept the first time it occurs: a set of the model holds a value once. */
  #distinct(members: readonly unknown[]): unknown[] {
    const out: unknown[] = [];
    for (const member of members) {
      if (!out.some((each) => this.same(each, member))) {
        out.push(member);
      }
    }
    return out;
  }

  /** Which value of the model `value` is, or `undefined` where it is outside the model. */
  #kind(value: unknown): MetaKind | undefined {
    const kind = metaKindOf(value);
    if (kind === undefined || !holdsOthers(kind)) {
      return kind;
    }
    const height = this.#height(value as object, kind, new Set());
    if (height === TOO_DEEP) {
      this.#heights.set(value as object, OUTSIDE);
    }
    return height === OUTSIDE || height === LEAF || height === TOO_DEEP ? undefined : kind;
  }

  /**
   * How deep `value` nests, a value that holds no list, set, map or record being 0; `OUTSIDE`
   * where it is outside the model, and where any value it holds is, since a value that holds one
   * that nests without end nests without end itself; and `TOO_DEEP` where the walk went past the
   * bound of depth, which only the value it began at is remembered as.
   */
  #height(value: object, kind: "list" | "set" | "map" | "record", path: Set<object>): number {
    const known = this.#heights.get(value);
    if (known !== undefined) {
      return known;
    }
    if (path.has(value)) {
      // Every value on the way here holds this one, which holds itself, so each nests without end.
      return OUTSIDE;
    }
    if (path.size >= DEPTH) {
      // The value the walk began at nests deeper than the bound. Those on the way may not, read
      // from where they are, so none is remembered but that one.
      return TOO_DEEP;
    }
    const parts = partsOf(value, kind);
    if (parts === undefined) {
      this.#heights.set(value, LEAF);
      return LEAF;
    }
    path.add(value);
    let height = 0;
    for (const each of parts) {
      const inner = metaKindOf(each);
      if (inner !== undefined && holdsOthers(inner)) {
        const below = this.#height(each as object, inner, path);
        if (below === TOO_DEEP) {
          return TOO_DEEP;
        }
        if (below === OUTSIDE) {
          height = OUTSIDE;
          break;
        }
        height = Math.max(height, below);
      }
    }
    path.delete(value);
    const found = height >= DEPTH ? OUTSIDE : height + 1;
    this.#heights.set(value, found);
    return found;
  }
}

/**
 * The values `value` holds, or `undefined` where how it holds them puts it outside the model: a
 * list with a hole or a getter, a record with a getter, a `Map` with a key that is not a string.
 * That is told from the value alone, before any value it holds is read.
 */
function partsOf(value: object, kind: "list" | "set" | "map" | "record"): unknown[] | undefined {
  const parts: unknown[] = [];
  switch (kind) {
    case "list": {
      const list = value as readonly unknown[];
      if (hasHole(list)) {
        return undefined;
      }
      for (let i = 0; i < list.length; i += 1) {
        const element = elementAt(list, i);
        if (element === GETTER) {
          return undefined;
        }
        parts.push(element);
      }
      return parts;
    }
    case "set":
      return [...eachSetMember(value)];
    default:
      for (const [name, each] of eachMember(value, kind)) {
        if (typeof name !== "string" || each === GETTER) {
          return undefined;
        }
        parts.push(each);
      }
      return parts;
  }
}

/** The height of a value that nests without end, or deeper than the bound. */
const OUTSIDE = Number.POSITIVE_INFINITY;

/**
 * The height of a list, set, map or record outside the model by how it holds its values. It is
 * compared as itself alone, and what holds it is no deeper for it.
 */
const LEAF = -1;

/** The height a walk that went past the bound of depth gives back to where it began. */
const TOO_DEEP = -2;

function isMembers(kind: MetaKind): boolean {
  return kind === "map" || kind === "record";
}

/**
 * Whether two values outside the model are the same: as the `equals` of the first says, where it
 * is an instance of a class that has one, and otherwise only where they are one value. A plain
 * object, an array, a `Set` and a `Map` have no `equals` of their own to ask, even where a member
 * is named so.
 *
 * A value of this library's classes outside the model, such as a `Path`, is compared by its class's
 * `equals` only with one of the same class, and only where this copy's constructors made both: its
 * methods rely on what the constructor made, which an object made by `Object.create` or by another
 * copy does not hold. Any other such object is the same as itself alone.
 */
function outsideSame(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || a === null || metaKindOf(a) !== undefined) {
    return Object.is(a, b);
  }
  if (carriesLibraryTag(a) && !(isMade(a) && isMade(b) && Object.getPrototypeOf(a) === Object.getPrototypeOf(b))) {
    return Object.is(a, b);
  }
  const equals = (a as { equals?: unknown }).equals;
  return typeof equals === "function" ? (equals as (other: unknown) => unknown).call(a, b) === true : Object.is(a, b);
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
    case "undefined":
      return "u";
    default:
      if (value === null) {
        return "z";
      }
      if (isExactly(value, Decimal)) {
        return `d${value.coefficient}:${value.scale}`;
      }
      if (isExactly(value, Float)) {
        return `f${value.width}:${Object.is(value.value, -0) ? "-0" : value.value}`;
      }
      return undefined;
  }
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
 * How a value is written in a message.
 *
 * The specification's message forms are written as it says: a boolean, an integer and a string as
 * they are, a float and a decimal in their message forms, a temporal value as its `toString`
 * writes it, and a list as `[a, b]`. The metadata a decoder of this library holds includes values
 * of types that have no message form there, which a message still writes: a bigint in decimal, a
 * set as a list, a map and a record as `{name: value}`, and the issues of a `one_of_failed` as
 * their paths and codes, every part in its message form.
 *
 * It answers for any value and runs no code of the program's, so it writes what is not a value of
 * the model by its name, `<Date>`, `<Point>` or `<function>`, and a property that is a getter as
 * `<getter>`. A value held in itself is `<cycle>`, and a value past the depth or the count a message
 * writes `…`: it stops reading where it stops writing. It throws only where a `Proxy` it reads
 * through throws (data.ts).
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
      return `[${each(issuesOf(value as Issues), budget, (issue) => {
        budget.left -= 1;
        return issue.path.isRoot ? issue.code : `${issue.path.toString()} ${issue.code}`;
      })}]`;
  }
  const held = value as object;
  if (holders.includes(held)) {
    return "<cycle>";
  }
  if (holders.length >= MESSAGE_FORM_DEPTH) {
    return "…";
  }
  const inner = [...holders, held];
  switch (kind) {
    case "list":
      return `[${each(indices(held as readonly unknown[]), budget, (i) => form(elementAt(held as readonly unknown[], i), inner, budget))}]`;
    case "set":
      return `[${each(eachSetMember(held), budget, (v) => form(v, inner, budget))}]`;
    case "map":
      return `{${each(eachMember(held, kind), budget, ([key, v]) => `${form(key, inner, budget)}: ${form(v, inner, budget)}`)}}`;
    case "record":
      return `{${each(eachMember(held, kind), budget, ([name, v]) => `${name as string}: ${form(v, inner, budget)}`)}}`;
  }
}

/** The indices of `list`, one at a time. */
function* indices(list: readonly unknown[]): Generator<number> {
  for (let i = 0; i < list.length; i += 1) {
    yield i;
  }
}

/** What `write` writes of each of `values`, read one at a time and no further than `budget` lasts. */
function each<V>(values: Iterable<V>, budget: { left: number }, write: (v: V) => string): string {
  const out: string[] = [];
  for (const v of values) {
    if (budget.left <= 0) {
      out.push("…");
      break;
    }
    out.push(write(v));
  }
  return out.join(", ");
}
