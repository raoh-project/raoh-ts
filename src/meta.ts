// Values of the value model: how they are compared, ordered and written in a message.
//
// Each tells what a value is as metadata.ts does, by how it is held (data.ts). Comparing and
// writing are different questions, and each has its own answer for a value outside the model:
// comparing asks what the program says its values mean, and writing asks nothing of the program.

import { Decimal } from "./decimal.ts";
import { GETTER, callFunction, elementAt, inWords, inheritedProperty, nameOf } from "./data.ts";
import { Float, compareFloats } from "./float.ts";
import { type Issues, issuesOf } from "./issue.ts";
import { HEIGHT, type Holder, eachMember, eachSetMember, holdsOthers, lexemeText, metaKindOf, partsOf } from "./metadata.ts";
import { ValueSet, valueSetIndex, valueSetMembers } from "./set.ts";
import { type Temporal, temporalKey } from "./temporal.ts";
import { carriesLibraryTag, isExactly, madeBy } from "./copy.ts";
import { components } from "./graph.ts";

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

/** Whether two values are the same, as one comparison run asks it. */
export type Sameness = (a: unknown, b: unknown) => boolean;

/**
 * `same` as one comparison run asks it, the run made the first time it is asked, so that a question
 * a key answers makes no run.
 */
export function sameRun(): Sameness {
  let comparison: Comparison | undefined;
  return (a, b) => (comparison ??= new Comparison()).same(a, b);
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
  return new Comparison().comparand(value) as Comparand;
}

/**
 * One run of comparisons. It reads each value it compares into a comparand, as {@link comparand}
 * makes one, once however many times the run is given it, and compares comparands alone: what it
 * finds is found of values nothing changes, so it holds whatever runs between two questions.
 * Whether a value is in the model is decided as its comparand is made, from the whole of what it
 * holds read once (graph.ts), so a comparison of two values of the model walks two finite trees,
 * one of a value outside it compares nothing inside it, and what is decided of a value depends on
 * the value alone, not on what was compared before.
 *
 * A comparand is made of a value as it is when the run first reads it. Nothing of the library's
 * changes a value, and an `equals` keeps the contract {@link same} relies on, so a value is as its
 * comparand holds it for the whole run. An `equals` is the program's code, which may make values of
 * its own and change them: a `same` it asks is a comparison of its own, which uses nothing this one
 * made.
 */
export class Comparison {
  /** The height of each list, set, map and record read: `OUTSIDE` for one outside the model. */
  readonly #heights = new Map<object, number>();
  /** What {@link comparand} made of each value. */
  readonly #comparands = new Map<object, unknown>();
  /**
   * Whether each pair of comparands compared within the question {@link same} is answering is the
   * same, whichever the answer. A part held in many places is compared with another once within the
   * question, however many times it reaches the pair, and an `equals` is asked once a pair.
   */
  readonly #compared = new Map<object, Map<object, boolean>>();

  /**
   * Whether the two are the same value, as {@link same} says. What it found of pairs is kept for
   * this question alone, which is where it is asked again: a run that compares many values with
   * one another keeps no answer for each pair of them.
   */
  same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
      return true;
    }
    try {
      return this.#same(this.comparand(a), this.comparand(b));
    } finally {
      this.#compared.clear();
    }
  }

  /** Whether `a` and `b`, two comparands, are the same. */
  #same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
      return true;
    }
    const kept = Kept.of(a);
    const other = Kept.of(b);
    if (kept === undefined || other === undefined) {
      if (kept !== undefined || other !== undefined) {
        // A value kept as itself alone is the value it was made of, whatever that holds now.
        return Object.is(COMPARANDS.get(a as object) ?? a, COMPARANDS.get(b as object) ?? b);
      }
    } else {
      const known = this.#compared.get(kept)?.get(other);
      if (known !== undefined) {
        return known;
      }
      const found = sameOutside(kept.value, kept.rule, other.value);
      this.#remember(kept, other, found);
      return found;
    }
    const kind = metaKindOf(a);
    if (kind !== metaKindOf(b)) {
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
      case "record":
        return this.#sameHolders(a as object, b as object, kind);
      default:
        // A scalar is the same only as itself, which Object.is said it is not; issues are the
        // same only as themselves.
        return false;
    }
  }

  /**
   * `value` as {@link comparand} fixes it, made once in this run: a list as a frozen array, a set as
   * a `ValueSet`, a map or a record as a frozen plain object, each of the comparands of what it
   * holds, and a value outside the model kept with its rule. A comparand is its own comparand.
   */
  comparand(value: unknown): unknown {
    if (typeof value !== "object" || value === null || COMPARANDS.has(value)) {
      // A primitive is compared by what it is, which nothing changes; a function as itself.
      return value;
    }
    const kind = metaKindOf(value);
    if (kind !== undefined && !holdsOthers(kind)) {
      // A value of this library's classes is frozen when made.
      return value;
    }
    const known = this.#comparands.get(value);
    if (known !== undefined) {
      return known;
    }
    if (kind === undefined) {
      return this.#made(value, new Kept(value, ruleOf(value)));
    }
    this.#measure(value);
    return this.#comparands.get(value);
  }

  /** Keeps `made` as the comparand of `value`. */
  #made(value: object, made: object): object {
    COMPARANDS.set(made, value);
    this.#comparands.set(value, made);
    return made;
  }

  /**
   * Whether `a` and `b`, two comparands of a kind that holds others, hold the same, asked once a pair
   * within the question under way. It calls {@link #same} directly at each level, so that a value
   * nested to the bound costs the stack two calls a level.
   */
  #sameHolders(a: object, b: object, kind: "list" | "set" | "record"): boolean {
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
          found = this.#same(x[i], y[i]);
        }
        break;
      }
      case "set": {
        // A ValueSet holds each of its members once, and finds one by its key where it has one.
        const x = valueSetMembers(a as ValueSet<unknown>);
        const y = valueSetIndex(b as ValueSet<unknown>);
        const sameAsMember = (member: unknown, value: unknown): boolean => this.#same(value, member);
        found = x.length === y.size;
        for (let i = 0; found && i < x.length; i += 1) {
          found = y.classOf(x[i], sameAsMember) >= 0;
        }
        break;
      }
      default: {
        const x = a as Readonly<Record<string, unknown>>;
        const y = b as Readonly<Record<string, unknown>>;
        const names = Object.keys(x);
        found = names.length === Object.keys(y).length;
        for (let i = 0; found && i < names.length; i += 1) {
          const name = names[i] as string;
          found = Object.hasOwn(y, name) && this.#same(x[name], y[name]);
        }
      }
    }
    this.#remember(a, b, found);
    return found;
  }

  #remember(a: object, b: object, found: boolean): void {
    let known = this.#compared.get(a);
    if (known === undefined) {
      known = new Map();
      this.#compared.set(a, known);
    }
    known.set(b, found);
  }

  /**
   * Makes the comparand of each list, set, map and record `root` reaches and this run has not read,
   * from the innermost out, each from the comparands of what it holds, so that nothing is made by
   * recursion: a frozen copy where it is a value of the model, and itself alone kept where it is
   * not. It is not where it holds itself, nests deeper than {@link HEIGHT}, or holds a value that
   * does, since what holds a value that nests without end nests without end itself (`OUTSIDE`); nor
   * where how it holds its values is no way a value of the model holds them, a getter, a hole or a
   * key that is no text, which leaves what holds it a value of the model (`LEAF`). Each is told by
   * what it holds alone.
   */
  #measure(root: object): void {
    const partsBy = new Map<object, (readonly [unknown, unknown])[] | undefined>();
    const reach = (value: object): object[] => {
      const parts = partsOf(value, metaKindOf(value) as Holder);
      const held = parts?.every(([name, each]) => each !== GETTER && (name === undefined || typeof name === "string")) === true
        ? parts
        : undefined;
      partsBy.set(value, held);
      return (held ?? []).map(([, each]) => each).filter((each): each is object => isHolder(each) && !this.#heights.has(each));
    };
    for (const { members, cyclic } of components(root, reach)) {
      for (const value of members) {
        const parts = partsBy.get(value);
        const height = cyclic ? OUTSIDE : this.#heightOver(parts);
        this.#heights.set(value, height);
        this.#made(value, parts === undefined || height === OUTSIDE ? new Kept(value, ITSELF) : this.#copy(value, parts));
      }
    }
  }

  /** The height of what holds `parts`, each part that holds others measured, or `LEAF` where it holds them as no value of the model does. */
  #heightOver(parts: readonly (readonly [unknown, unknown])[] | undefined): number {
    if (parts === undefined) {
      return LEAF;
    }
    let height = 0;
    for (const [, each] of parts) {
      if (isHolder(each)) {
        const below = this.#heights.get(each) as number;
        if (below === OUTSIDE) {
          return OUTSIDE;
        }
        height = Math.max(height, below);
      }
    }
    return height >= HEIGHT ? OUTSIDE : height + 1;
  }

  /** `value`, a value of the model, as a frozen copy of the comparands of `parts`, each made already. */
  #copy(value: object, parts: readonly (readonly [unknown, unknown])[]): object {
    const kind = metaKindOf(value);
    if (kind === "list") {
      return Object.freeze(parts.map(([, each]) => this.comparand(each)));
    }
    if (kind === "set") {
      return ValueSet.of(parts.map(([, each]) => this.comparand(each)));
    }
    const out: Record<string, unknown> = {};
    for (const [name, each] of parts) {
      Object.defineProperty(out, name as string, { value: this.comparand(each), enumerable: true });
    }
    return Object.freeze(out);
  }
}

/** Whether `value` is a list, set, map or record. */
function isHolder(value: unknown): value is object {
  const kind = metaKindOf(value);
  return kind !== undefined && holdsOthers(kind);
}

/** The height of a value that nests without end, or deeper than the bound. */
const OUTSIDE = Number.POSITIVE_INFINITY;

/**
 * The height of a list, set, map or record outside the model by how it holds its values. It is
 * compared as itself alone, and what holds it is no deeper for it.
 */
const LEAF = -1;

/**
 * Every comparand a {@link Comparison} made, a frozen array or record, a `ValueSet` or a
 * {@link Kept}, holding comparands alone, with the value it was made of: a value kept as itself
 * alone is the same as that value, whatever the value holds now.
 */
const COMPARANDS = new WeakMap<object, object>();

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
  return callFunction(rule.equals, a, b) === true;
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
 * A key two values share exactly when they are the same value: for every scalar of the model, and
 * for a list, set, map or record of the model that holds only values with a key. `undefined` for a
 * value that has to be compared with {@link same}: a value outside the model, issues, and what holds
 * one.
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
      switch (metaKindOf(value)) {
        case "decimal":
          return `d${(value as Decimal).coefficient}:${(value as Decimal).scale}`;
        case "float": {
          const { width, value: held } = value as Float;
          return `f${width}:${Object.is(held, -0) ? "-0" : held}`;
        }
        case "lexeme":
          // A JSON number kept as written is the same as another written alike.
          return `x${lexemeText(value as object)}`;
        case "temporal":
          return temporalKey(value as Temporal);
        case "list":
        case "set":
        case "map":
        case "record":
          // What the value holds as a comparison reads it: a copy where it is a value of the model,
          // and itself kept, which has no key, where it is not.
          return structureKey(new Comparison().comparand(value));
        default:
          return undefined;
      }
  }
}

/**
 * The longest key a structure is given. A structure that holds one value in many places can have a
 * key far longer than the structure; past this one it has none, and is compared with `same`, which
 * gives what its key would.
 */
const KEY_LENGTH = 1 << 20;

/** The key of each comparand of a list, set or record, `null` where it has none, made once. */
const STRUCTURE_KEYS = new WeakMap<object, string | null>();

/**
 * The key of `held`, a comparand: for a list, set or record of the model, its kind, how many values
 * it holds, and the key of each, each part written after its length so that no two values share a
 * key; a set's members, and a record's names, in the order of their keys, since their order is no
 * part of the value. A map's comparand is a record. `undefined` where `held` is outside the model,
 * or holds a value that has no key, or where its key would be longer than {@link KEY_LENGTH}.
 */
function structureKey(held: unknown): string | undefined {
  const kind = metaKindOf(held);
  if (kind === undefined || !holdsOthers(kind)) {
    // A value kept as itself, or one a comparand holds as it is.
    return kind === undefined ? undefined : keyOf(held);
  }
  const holder = held as object;
  const known = STRUCTURE_KEYS.get(holder);
  if (known !== undefined) {
    return known ?? undefined;
  }
  let key: string | undefined;
  if (kind === "list" || kind === "set") {
    const parts: string[] = [];
    for (const each of kind === "list" ? (holder as readonly unknown[]) : valueSetMembers(holder as ValueSet<unknown>)) {
      const part = keyOfHeld(each);
      if (part === undefined) {
        break;
      }
      parts.push(part);
    }
    const count = kind === "list" ? (holder as readonly unknown[]).length : (holder as ValueSet<unknown>).size;
    if (parts.length === count) {
      if (kind === "set") {
        parts.sort();
      }
      key = `${kind === "list" ? "[" : "<"}${count}|${parts.map(lengthFirst).join("")}`;
    }
  } else {
    const names = Object.keys(holder).sort();
    const parts: string[] = [];
    for (const name of names) {
      const part = keyOfHeld((holder as Readonly<Record<string, unknown>>)[name]);
      if (part === undefined) {
        break;
      }
      parts.push(lengthFirst(name), lengthFirst(part));
    }
    if (parts.length === names.length * 2) {
      key = `{${names.length}|${parts.join("")}`;
    }
  }
  if (key !== undefined && key.length > KEY_LENGTH) {
    key = undefined;
  }
  STRUCTURE_KEYS.set(holder, key ?? null);
  return key;
}

/** The key of a value a comparand holds, itself a comparand. */
function keyOfHeld(value: unknown): string | undefined {
  return typeof value === "object" && value !== null ? structureKey(value) : keyOf(value);
}

function lengthFirst(part: string): string {
  return `${part.length}:${part}`;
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
