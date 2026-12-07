// Values of the value model: how they are compared, ordered and written in a message.
//
// Each tells what a value is as metadata.ts does, by how it is held (data.ts). Comparing and
// writing are different questions, and each has its own answer for a value outside the model:
// comparing asks what the program says its values mean, and writing asks nothing of the program.

import { Decimal } from "./decimal.ts";
import { GETTER, elementAt, hasHole, inWords, inheritedProperty, nameOf } from "./data.ts";
import { Float, compareFloats } from "./float.ts";
import { type Issues, issuesOf } from "./issue.ts";
import { type MetaKind, eachMember, eachSetMember, holdsOthers, lexemeText, metaKindOf, setMembers } from "./metadata.ts";
import { ValueSet } from "./set.ts";
import type { Temporal } from "./temporal.ts";
import { carriesLibraryTag, isExactly, madeBy } from "./copy.ts";
import { components } from "./graph.ts";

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
  return comparisonUnderWay().same(a, b);
}

/** Whether `value` occurs in `values`, compared as {@link same} compares them. */
export function includesSame(values: readonly unknown[], value: unknown): boolean {
  const comparison = comparisonUnderWay();
  return values.some((each) => comparison.same(each, value));
}

/** The comparison answering a question now, while it asks an `equals` of the program's. */
let underWay: Comparison | undefined;

/**
 * The comparison to answer a question with: the one under way where an `equals` it asks asks
 * {@link same} in turn, as an `equals` that compares its parts does, so that its question is part
 * of the one under way and the pairs it reaches are compared once; a new one otherwise.
 */
export function comparisonUnderWay(): Comparison {
  return underWay ?? new Comparison();
}

declare const COMPARAND: unique symbol;

/**
 * A value as a decoder keeps one it compares with: what {@link comparand} made of it, which only
 * {@link same} and {@link includesSame} read. It is no value of the type it was made from.
 */
export type Comparand = { readonly [COMPARAND]: true };

/**
 * `value` as {@link same} compares it, fixed now: {@link same} gives for it and any other value what
 * it gives for `value` and that value as `value` is now, however `value` changes afterwards. What
 * is fixed is both what it holds and how each part of it is compared. Each list, set, map and record
 * of the model in it is copied, once however many times it is held. Each value outside the model is
 * kept with the way it is compared, decided now: as itself alone, or by the `equals` it has now, a
 * value whose `equals` keeps the contract {@link same} relies on. So a list outside the model for
 * holding itself is compared as itself alone even after it no longer does.
 */
export function comparand(value: unknown): Comparand {
  return comparisonUnderWay().comparand(value) as Comparand;
}

/**
 * One run of comparisons, which remembers what it found of each value it read: whether it is in
 * the model, and which pairs are the same. Whether a value is in the model is decided before any
 * part of it is compared, from the whole of what it holds read once (graph.ts), so a comparison of
 * two values of the model walks two finite trees, one of a value outside it compares nothing inside
 * it, and what is decided of a value depends on the value alone, not on what was compared before.
 *
 * What it remembers holds while the values do not change. Nothing of the library's changes them,
 * and an `equals` it asks keeps the contract {@link same} relies on, so they do not during one run.
 */
export class Comparison {
  /** The height of each list, set, map and record read: `OUTSIDE` for one outside the model. */
  readonly #heights = new Map<object, number>();
  /**
   * Whether each pair compared within the question {@link same} is answering is the same, whichever
   * the answer: two lists, sets, maps or records of the model, and two values outside it, which an
   * `equals` answers the same for as long as they do not change. A value held in many places is
   * compared with another once within the question, however many times it reaches the pair. A value
   * a comparand keeps is paired as the comparand's, since it is compared by the rule kept with it.
   */
  readonly #compared = new Map<unknown, Map<unknown, boolean>>();
  /** Whether a question is being answered, which a `same` asked by an `equals` it asks is part of. */
  #asking = false;
  /** The members of each set compared, each counted once. */
  readonly #members = new Map<object, readonly unknown[]>();
  /** What {@link comparand} made of each value. */
  readonly #comparands = new Map<object, unknown>();

  /**
   * Whether the two are the same value, as {@link same} says. What it found of pairs is kept for
   * this question alone, which is where it is asked again: a run that compares many values with
   * one another keeps no answer for each pair of them.
   */
  same(a: unknown, b: unknown): boolean {
    if (this.#asking) {
      return this.#same(a, b);
    }
    const outer = underWay;
    this.#asking = true;
    underWay = this;
    try {
      return this.#same(a, b);
    } finally {
      this.#asking = false;
      underWay = outer;
      this.#compared.clear();
    }
  }

  /** Whether `a`, compared by `rule`, is the same as `b`, a value outside the model, asked once a pair. */
  #outside(key: unknown, a: unknown, rule: Rule, b: unknown): boolean {
    const known = this.#compared.get(key)?.get(b);
    if (known !== undefined) {
      return known;
    }
    const found = sameOutside(a, rule, b);
    this.#remember(key, b, found);
    return found;
  }

  #same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
      return true;
    }
    const kept = Kept.of(a) ?? Kept.of(b);
    if (kept !== undefined) {
      const given = kept === a ? b : a;
      const other = Kept.of(given)?.value ?? given;
      return Object.is(kept.value, other) || (this.#kind(other) === undefined && this.#outside(kept, kept.value, kept.rule, other));
    }
    const kind = this.#kind(a);
    const other = this.#kind(b);
    if (kind === undefined || other === undefined) {
      return kind === undefined && other === undefined && this.#outside(a, a, ruleOf(a), b);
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
    if (typeof value !== "object" || value === null) {
      // A primitive is compared by what it is, which nothing changes; a function as itself.
      return value;
    }
    const known = this.#comparands.get(value);
    if (known !== undefined) {
      return known;
    }
    const kind = this.#kind(value);
    let made: unknown;
    if (kind === undefined) {
      made = new Kept(value, ruleOf(value));
    } else if (!holdsOthers(kind)) {
      // A value of this library's classes is frozen when made.
      made = value;
    } else if (kind === "list") {
      const list = value as readonly unknown[];
      made = Object.freeze(Array.from({ length: list.length }, (_, i) => this.comparand(elementAt(list, i))));
    } else if (kind === "set") {
      made = ValueSet.of(setMembers(value).map((member) => this.comparand(member)));
    } else {
      const out: Record<string, unknown> = {};
      for (const [name, each] of eachMember(value, kind)) {
        Object.defineProperty(out, name as string, { value: this.comparand(each), enumerable: true });
      }
      made = Object.freeze(out);
    }
    this.#comparands.set(value, made);
    return made;
  }

  #sameHolders(a: object, b: object, kind: MetaKind, other: MetaKind): boolean {
    const known = this.#compared.get(a)?.get(b);
    if (known !== undefined) {
      return known;
    }
    let found: boolean;
    switch (kind) {
      case "list": {
        const x = a as readonly unknown[];
        const y = b as readonly unknown[];
        found = x.length === y.length;
        for (let i = 0; found && i < x.length; i += 1) {
          found = this.#same(elementAt(x, i), elementAt(y, i));
        }
        break;
      }
      case "set": {
        const x = this.#distinct(a);
        const y = this.#distinct(b);
        found = x.length === y.length && x.every((member) => y.some((each) => this.#same(member, each)));
        break;
      }
      default: {
        const x = [...eachMember(a, kind as "map" | "record")];
        const y = new Map(eachMember(b, other as "map" | "record"));
        found = x.length === y.size && x.every(([name, value]) => y.has(name) && this.#same(value, y.get(name)));
      }
    }
    this.#remember(a, b, found);
    this.#remember(b, a, found);
    return found;
  }

  #remember(a: unknown, b: unknown, found: boolean): void {
    let known = this.#compared.get(a);
    if (known === undefined) {
      known = new Map();
      this.#compared.set(a, known);
    }
    known.set(b, found);
  }

  /** The members of `set`, each kept the first time it occurs: a set of the model holds a value once. */
  #distinct(set: object): readonly unknown[] {
    const known = this.#members.get(set);
    if (known !== undefined) {
      return known;
    }
    const out: unknown[] = [];
    for (const member of setMembers(set)) {
      if (!out.some((each) => this.#same(each, member))) {
        out.push(member);
      }
    }
    this.#members.set(set, out);
    return out;
  }

  /** Which value of the model `value` is, or `undefined` where it is outside the model. */
  #kind(value: unknown): MetaKind | undefined {
    const kind = metaKindOf(value);
    if (kind === undefined || !holdsOthers(kind)) {
      return kind;
    }
    if (!this.#heights.has(value as object)) {
      this.#measure(value as object);
    }
    const height = this.#heights.get(value as object) as number;
    return height === OUTSIDE || height === LEAF ? undefined : kind;
  }

  /**
   * Records the height of each list, set, map and record `root` reaches and this run has not read:
   * how deep it nests, one that holds none being 1; `LEAF` where how it holds its values puts it
   * outside the model; and `OUTSIDE` where it holds itself, nests deeper than the bound, or holds a
   * value that does, since what holds a value that nests without end nests without end itself.
   * Each is told from the innermost out, by what it holds alone.
   */
  #measure(root: object): void {
    const holders = new Map<object, readonly object[] | undefined>();
    const reach = (value: object): readonly object[] => {
      const held = partsOf(value, metaKindOf(value) as Holder)?.filter(isHolder);
      holders.set(value, held);
      return held?.filter((each) => !this.#heights.has(each)) ?? [];
    };
    for (const { members, cyclic } of components(root, reach)) {
      for (const value of members) {
        this.#heights.set(value, cyclic ? OUTSIDE : this.#heightOver(holders.get(value)));
      }
    }
  }

  /** The height of what holds `held`, each of them measured, or `LEAF` where it holds none of the model. */
  #heightOver(held: readonly object[] | undefined): number {
    if (held === undefined) {
      return LEAF;
    }
    let height = 0;
    for (const each of held) {
      const below = this.#heights.get(each) as number;
      if (below === OUTSIDE) {
        return OUTSIDE;
      }
      height = Math.max(height, below);
    }
    return height >= DEPTH ? OUTSIDE : height + 1;
  }
}

/** A kind of value that holds others. */
type Holder = "list" | "set" | "map" | "record";

/** Whether `value` is a list, set, map or record. */
function isHolder(value: unknown): value is object {
  const kind = metaKindOf(value);
  return kind !== undefined && holdsOthers(kind);
}

/**
 * The values `value` holds, or `undefined` where how it holds them puts it outside the model: a
 * list with a hole or a getter, a record with a getter, a `Map` with a key that is not a string.
 * That is told from the value alone, before any value it holds is read.
 */
function partsOf(value: object, kind: Holder): unknown[] | undefined {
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

function isMembers(kind: MetaKind): boolean {
  return kind === "map" || kind === "record";
}

/**
 * How a value outside the model is compared, told from that value alone: by `equals`, the method it
 * has when this is told, or as itself alone where `equals` is undefined. `owner` is the class of
 * this library's whose constructor made it, where one did.
 */
interface Rule {
  readonly equals: Function | undefined;
  readonly owner: Function | undefined;
}

const ITSELF: Rule = { equals: undefined, owner: undefined };

/**
 * How `value`, a value outside the model, is compared: by the `equals` of the class it is an
 * instance of, where it has one, and as itself alone otherwise. A plain object, an array, a `Set`
 * and a `Map` have no `equals` of their own to ask, even where a member is named so: one outside
 * the model is the same as itself alone. So is a value carrying the name of one of this library's
 * classes that no constructor of this copy made: its methods rely on what the constructor made.
 */
function ruleOf(value: unknown): Rule {
  if (typeof value !== "object" || value === null || metaKindOf(value) !== undefined) {
    return ITSELF;
  }
  const owner = madeBy(value);
  if (owner === undefined && carriesLibraryTag(value)) {
    return ITSELF;
  }
  // `equals` is read as it is held, so a getter named so is not run: asking `equals` is the one
  // code of the program's a comparison runs, and a getter is not that method.
  const equals = inheritedProperty(value, "equals");
  return typeof equals === "function" ? { equals, owner } : ITSELF;
}

/**
 * Whether `a`, a value outside the model compared by `rule`, is the same as `b`, another: where
 * `rule` has an `equals`, as it says, and otherwise only where they are one value. A value of this
 * library's classes, such as a `Path`, is compared by its class's `equals` only with one that the
 * same constructor made, of the same class.
 */
function sameOutside(a: unknown, rule: Rule, b: unknown): boolean {
  if (Object.is(a, b) || rule.equals === undefined) {
    return Object.is(a, b);
  }
  if (rule.owner !== undefined && !(madeBy(b) === rule.owner && Object.getPrototypeOf(b) === Object.getPrototypeOf(a))) {
    return false;
  }
  return rule.equals.call(a, b) === true;
}

/**
 * A value outside the model, as a comparand holds it: with how it is compared, told when the
 * comparand was made, so that a change to it, or to what it holds, does not change how it is
 * compared. It is no list, set, map or record, so what holds it nests no deeper for it.
 */
class Kept {
  readonly #kept = true;
  readonly value: object;
  readonly rule: Rule;

  constructor(value: object, rule: Rule) {
    this.value = value;
    this.rule = rule;
    Object.freeze(this);
  }

  /** `value`, where it is one this module made, and `undefined` otherwise. */
  static of(value: unknown): Kept | undefined {
    return typeof value === "object" && value !== null && #kept in value ? (value as Kept) : undefined;
  }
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
