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
// `Map` of text keys is held as a record.
//
// Whatever holds an issue reads that form: its message, its JSON, an issue that holds it among the
// candidates of a `one_of_failed`. So what this module records of each value it made is what those
// readers rely on, and not only that the value was checked: how deep the value nests and how many
// values it writes, as the JSON of an issue writes it. A value is held only where both are within
// the bounds below, counted over the whole value, the parts it was given already held included. So
// a value made of held values, however many times over, is one the JSON can write; and a value that
// holds one part in many places, which is read once, is not one whose JSON writes that part more
// times than the bound.
//
// Two operations make that form, and both read a value by what it holds (data.ts), running no
// code of the program's. `admitted` takes the metadata a caller gives an issue, and refuses with a
// `TypeError` whatever is not such a value or goes past a bound. `described` takes a value a
// decoder gave, which a function the program handed the decoder may have made anything, and names
// in text each part that is no such value, and what goes past a bound: what nests too deep is held
// from the top and named below, and what writes too many values is named. What either makes of a
// value depends on that value alone, and not on the order its parts are read in.

import { isExactly, unmadeWords } from "./copy.ts";
import {
  GETTER,
  aNameOf,
  eachEntryOf,
  eachMemberOf,
  eachOwnProperty,
  elementAt,
  hasHole,
  isMap,
  isPlainObject,
  isSet,
  membersOfSet,
  nameOf,
} from "./data.ts";
import { Decimal } from "./decimal.ts";
import { Float, floatTag } from "./float.ts";
import { components } from "./graph.ts";
import { JsonNumber, rawNumberOf } from "./input.ts";
import { Issue, Issues, heldIssues, issuesOf } from "./issue.ts";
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

/** A kind of value that holds others. */
export type Holder = "list" | "set" | "map" | "record";

/**
 * How many levels the JSON of a value an issue's metadata holds nests at most: a list, a set, a
 * record, and each issue among the candidates of a `one_of_failed` with its metadata, is a level.
 * The specification sets no bound; this is what this library writes, well within what
 * `JSON.stringify` and the stack of a JavaScript engine take.
 */
export const HEIGHT = 1000;

/** How many values the JSON of a value an issue's metadata holds writes at most. */
export const SIZE = 1_000_000;

/**
 * What this module knows of a value it holds: how many levels its JSON nests, how many values the
 * JSON writes, a part held in many places counted at each, and whether it is all the value it was
 * made from, no part of it named in its place.
 */
interface Facts {
  readonly height: number;
  readonly size: number;
  readonly whole: boolean;
}

const SCALAR: Facts = { height: 0, size: 1, whole: true };
const NAMED: Facts = { height: 0, size: 1, whole: false };
/** A float JSON cannot carry as a number, written as an object of its tag (float.ts). */
const TAGGED: Facts = { height: 1, size: 2, whole: true };

/** What the JSON of `value`, a scalar of the model of `kind`, writes: one value, or a float's tag. */
function scalarFacts(value: unknown, kind: MetaKind): Facts {
  if (kind === "number" || kind === "float") {
    return floatTag(kind === "number" ? (value as number) : (value as Float).value) === undefined ? SCALAR : TAGGED;
  }
  return SCALAR;
}

/** `a + b`, held at one past {@link SIZE}: whatever is past the bound is as far past it as needed. */
function sum(a: number, b: number): number {
  return Math.min(SIZE + 1, a + b);
}

/** Every list, set and record this module made, and every `Issues` it read, with what it knows of each. */
const held = new WeakMap<object, Facts>();

/**
 * Which value of the model `value` is held as, or `undefined` where it is none: a value of the
 * program's, an object whose class is not `Object`, a function, a symbol. A list, a set, a map or a
 * record is told by how it is held, not by what it holds; what it holds is for each reader to read.
 * A `Map` and a `Set` are told by what JavaScript holds them with, not by their prototype.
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
  if (isExactly(value, ValueSet)) {
    return "set";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  // A record is told by its prototype alone, and before a map or a set, which are told by asking
  // a built-in getter that refuses what it is not, a refusal that costs a thrown error.
  if (isPlainObject(value)) {
    return "record";
  }
  if (isSet(value)) {
    return "set";
  }
  return isMap(value) ? "map" : undefined;
}

/** Whether a value of `kind` holds other values. */
export function holdsOthers(kind: MetaKind): kind is Holder {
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

/**
 * What `value`, a list, set, map or record, holds, in order: each element or member, with its key
 * in a map or a record. A part that is a getter is {@link GETTER}, and a key of a `Map` is whatever
 * the map holds, for each reader to tell what that puts outside the model. A list with a hole holds
 * no value at that index, and is `undefined`, told before any element is read.
 */
export function partsOf(value: object, kind: Holder): (readonly [unknown, unknown])[] | undefined {
  switch (kind) {
    case "list": {
      const list = value as readonly unknown[];
      return hasHole(list) ? undefined : Array.from({ length: list.length }, (_, i) => [undefined, elementAt(list, i)] as const);
    }
    case "set":
      return Array.from(eachSetMember(value), (member) => [undefined, member] as const);
    default:
      return [...eachMember(value, kind)];
  }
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
 *   holds, holds itself, is reached through a getter, or takes the JSON of the metadata past
 *   {@link HEIGHT} levels or {@link SIZE} values
 */
export function admitted(meta: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const kind = metaKindOf(meta);
  if (kind !== "record" && kind !== "map") {
    throw new TypeError(`an issue's metadata is a record of named values, not ${aNameOf(meta)}`);
  }
  return new Reading("admit").read(meta, "an issue's metadata") as Readonly<Record<string, unknown>>;
}

/**
 * `meta`, metadata this library makes of what a decoder read, as an issue holds it: each value in
 * it as {@link described} holds it, so that a decoder's issue is made whatever the input, and is one
 * whose JSON stays within the bounds.
 */
export function describedMeta(meta: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return new Reading("describe").readRecord(meta, "an issue's metadata");
}

/**
 * `value`, a value a decoder gave, as an issue's metadata holds it: each part that is a value of
 * the model as it is, and each other part named in text. A part that is no value of the model is
 * named as JavaScript names it (`Date`, `function`, `Point`); a getter is named `getter`; a list,
 * set, map or record that holds itself, or that is part of one that holds it, by its name, wherever
 * it is reached; a list, set, map or record whose JSON would write more than {@link SIZE} values,
 * by its name; a string with an unpaired surrogate, a record with a member name that has one, a list with
 * a hole, and a `Map` with a key that is no text, by what each is. A value whose JSON nests past
 * {@link HEIGHT} levels is held to half of them from the top, and what nests below named. A set any
 * part of which is named is held as a list, since two members named alike are two members still. It
 * never throws, and what it gives an issue takes as it is.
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
 * `value` itself, a value a decoder is configured with and compares with, where it is a scalar of
 * the model: one no one can change, which is its own copy, and the one an issue holds.
 *
 * @throws {TypeError} where it is no such value, `what` naming it
 */
export function admittedScalar<T>(value: T, what: string): T {
  const kind = metaKindOf(value);
  if (kind === undefined || holdsOthers(kind) || kind === "issues") {
    throw new TypeError(`${what} is ${aNameOf(value)}, which is no number, string or temporal value`);
  }
  new Reading("admit").read(value, what);
  return value;
}

/**
 * What an issue's JSON writes of `issues`, held among a `one_of_failed`'s candidates: each issue an
 * object of its path, code, message and metadata.
 */
function issuesFacts(issues: Issues): Facts {
  const known = measuredIssues.get(issues);
  if (known !== undefined) {
    return known;
  }
  let height = 0;
  let size = 1;
  for (const issue of issuesOf(issues)) {
    // Every issue's metadata is one `admitted` or `describedMeta` made, which is held.
    const meta = held.get(issue.meta) as Facts;
    height = Math.max(height, meta.height + 1);
    size = sum(size, 4 + meta.size);
  }
  const found: Facts = { height: height + 1, size, whole: true };
  measuredIssues.set(issues, found);
  return found;
}

/**
 * What the JSON of each `Issues` read writes. It is no record that an issue holds them: a list of
 * issues each within the bounds can write more than the bounds, and whatever holds it is measured
 * with it.
 */
const measuredIssues = new WeakMap<Issues, Facts>();

/** What is known of `value`, a value as an issue holds it. */
function factsOf(value: unknown): Facts {
  const kind = metaKindOf(value) as MetaKind;
  if (kind === "issues") {
    return issuesFacts(value as Issues);
  }
  return holdsOthers(kind) ? (held.get(value as object) as Facts) : scalarFacts(value, kind);
}

/**
 * A list, set, map or record of `values`, as an issue holds one, and what is known of it; or
 * `undefined` where its JSON would go past {@link HEIGHT} levels or {@link SIZE} values. This is
 * the one place a value is recorded as held, and what is recorded is that it is within both.
 */
function copyOf(kind: Holder, values: readonly [string | undefined, Read][]): Read | undefined {
  let height = 0;
  let size = 1;
  let whole = true;
  for (const [, read] of values) {
    height = Math.max(height, read.facts.height);
    size = sum(size, read.facts.size);
    whole &&= read.facts.whole;
  }
  if (height + 1 > HEIGHT || size > SIZE) {
    return undefined;
  }
  let copy: object;
  switch (kind) {
    case "list":
      copy = Object.freeze(values.map(([, read]) => read.value));
      break;
    case "set":
      // A set's members are told apart by what they hold; a member named in its place is not
      // what it was, and two named alike are still two.
      copy = whole ? ValueSet.of(values.map(([, read]) => read.value)) : Object.freeze(values.map(([, read]) => read.value));
      break;
    case "map":
    case "record": {
      const out: Record<string, unknown> = {};
      for (const [name, read] of values) {
        Object.defineProperty(out, name as string, { value: read.value, enumerable: true });
      }
      copy = Object.freeze(out);
    }
  }
  const facts: Facts = { height: height + 1, size, whole };
  held.set(copy, facts);
  return { value: copy, facts };
}

/** What {@link cut} made of each value an issue holds, by the levels it was cut to. */
const cuts = new WeakMap<object, Map<number, Read>>();

/**
 * `value`, a value as an issue holds it, with what nests deeper than `levels` named: the levels
 * above held as they are, so what is said first is kept and what is furthest down is named. An
 * issue among a `one_of_failed`'s candidates is held with its metadata cut, as an object and its
 * metadata take two levels. What it makes depends on the value and the levels alone, and is made
 * once for each.
 */
function cut(value: unknown, levels: number): Read {
  const facts = factsOf(value);
  if (facts.height <= levels) {
    return { value, facts };
  }
  // A scalar whose JSON nests, a float written as its tag, holds nothing to cut: it is named. That
  // its JSON nests says nothing of what it is in JavaScript, where NaN is no object.
  if (!holdsValues(value)) {
    return namedRead(value);
  }
  const known = cuts.get(value as object)?.get(levels);
  if (known !== undefined) {
    return known;
  }
  const made = cutAnew(value as object, levels);
  let byLevels = cuts.get(value as object);
  if (byLevels === undefined) {
    byLevels = new Map();
    cuts.set(value as object, byLevels);
  }
  byLevels.set(levels, made);
  return made;
}

function cutAnew(value: object, levels: number): Read {
  const kind = metaKindOf(value) as "issues" | Holder;
  if (kind === "issues") {
    if (levels < 3) {
      return { value: nameOf(value), facts: NAMED };
    }
    const issues = new Issues(
      issuesOf(value as Issues).map(
        (issue) =>
          new Issue(issue.code, {
            messageKey: issue.messageKey,
            message: issue.givenMessage,
            path: issue.path,
            meta: cut(issue.meta, levels - 2).value as Readonly<Record<string, unknown>>,
          }),
      ),
    );
    return { value: issues, facts: issuesFacts(issues) };
  }
  if (levels === 0) {
    return { value: nameOf(value), facts: NAMED };
  }
  // A value this module holds is a frozen array, a ValueSet or a frozen record.
  const members: [string | undefined, unknown][] =
    kind === "record"
      ? [...eachOwnProperty(value)]
      : (kind === "set" ? valueSetMembers(value as ValueSet<unknown>) : (value as readonly unknown[])).map((each) => [undefined, each]);
  return copyOf(kind as Holder, members.map(([name, each]) => [name, cut(each, levels - 1)])) ?? namedRead(value);
}

/** Whether `value` is a list, set, map or record, or the issues of a `one_of_failed`: what holds values. */
function holdsValues(value: unknown): boolean {
  const kind = metaKindOf(value);
  return kind !== undefined && (kind === "issues" || holdsOthers(kind));
}

/** `value` named in its place. */
function namedRead(value: unknown): Read {
  return { value: nameOf(value), facts: NAMED };
}

const NO_TEXT = "string with an unpaired surrogate";

/** A value read, as an issue holds it, and what this module knows of that. */
interface Read {
  readonly value: unknown;
  readonly facts: Facts;
}

/** A value inside a list, set, map or record being read. */
interface Part {
  /** The member's name, for a map or a record. */
  readonly name: string | undefined;
  readonly value: unknown;
  readonly what: string;
  /** What it is, where it is no list, set, map or record still to read. */
  readonly read: Read | undefined;
  /** What it is, where it is one. */
  readonly node: Node | undefined;
}

/** A list, set, map or record not held yet, and what reading it found. */
interface Node {
  readonly value: object;
  readonly kind: Holder;
  readonly what: string;
  parts: Part[];
  /** Where how it holds its values puts it outside the model, what it is named. */
  shape: string | undefined;
  /** Whether it holds itself, or is part of a value that holds it. */
  cyclic: boolean;
  /** What its JSON would be, read whole: no part cut or named for a bound. */
  whole: Facts | undefined;
  /** It as an issue holds it, where its JSON read whole is within the bounds. */
  copy: Read | undefined;
  /** What {@link Reading.cutNode} made of it, by the levels it was cut to. */
  cuts: Map<number, Read>;
}

/**
 * One reading of a value into the form an issue holds: one that admits, refusing with a
 * `TypeError` what is not a value of the model; or one that describes, naming it.
 *
 * It reads each list, set, map and record once, whatever holds it in how many places, and then
 * decides from what it read alone (graph.ts): which of them hold themselves, and, from the innermost
 * out, how deep each nests and how much it writes. One whose JSON is within the bounds is copied
 * whole. One past them is held from the top down to the bound, what nests deeper named, and one
 * that still writes more than the bound of values is named whole. What is made of a value depends
 * on the value alone, not on the order its parts are read in. Nothing is read twice, and only the levels within the bound are read by
 * recursion, so a value nested however deep is read in time and stack that grow with what it holds
 * and the bound.
 */
class Reading {
  readonly #mode: "admit" | "describe";
  readonly #nodes = new Map<object, Node>();

  constructor(mode: "admit" | "describe") {
    this.#mode = mode;
  }

  read(value: unknown, what: string): unknown {
    const leaf = this.#leaf(value, what);
    if (leaf !== undefined) {
      // What is read without reading what it holds may still write past the bounds: the issues of a
      // one_of_failed, each issue within them.
      const made = cut(leaf.value, this.#levelsFor(leaf.facts, what));
      return made.facts.size > SIZE ? nameOf(value) : made.value;
    }
    const root = this.#node(value as object, metaKindOf(value) as Holder, what);
    for (const { members, cyclic } of components(root, (node) => this.#reach(node))) {
      for (const node of members) {
        node.cyclic = cyclic;
        if (cyclic) {
          this.#refuse(`${node.what} holds itself, which no copy of it can`);
        } else if (node.shape === undefined) {
          this.#measure(node);
        }
      }
    }
    if (root.shape !== undefined) {
      return root.shape;
    }
    if (root.cyclic) {
      return nameOf(root.value);
    }
    return this.cutNode(root, this.#levelsFor(root.whole as Facts, what)).value;
  }

  /**
   * The levels a value read whole as `facts` says is held to, where it is the value read. A reading
   * that admits refuses it past either bound, whether it was read here or held already, as the
   * issues of a `one_of_failed` are. One that describes cuts a value past the bound of depth to half
   * of it: an issue made of it, as one among the candidates of the next, then nests past the bound
   * again only after as many levels more, and is cut again only then, not at each level it is made
   * into.
   */
  #levelsFor(facts: Facts, what: string): number {
    if (facts.height > HEIGHT) {
      this.#refuse(`${what} nests deeper than ${HEIGHT} levels as an issue writes it`);
    }
    if (facts.size > SIZE) {
      this.#refuse(`${what} holds more than ${SIZE} values as an issue writes them`);
    }
    return facts.height > HEIGHT ? HEIGHT / 2 : HEIGHT;
  }

  /**
   * `meta`, a record of a few members this library made, as {@link read} reads it; and where that
   * names it for a bound, a record still, of its members each that holds others named, as an
   * issue's metadata is a record whatever a decoder read.
   */
  readRecord(meta: Readonly<Record<string, unknown>>, what: string): Readonly<Record<string, unknown>> {
    const made = this.read(meta, what);
    if (typeof made === "object") {
      return made as Readonly<Record<string, unknown>>;
    }
    const root = this.#nodes.get(meta) as Node;
    const members = root.parts.map(
      (part): [string | undefined, Read] => [part.name, part.read !== undefined && !holdsValues(part.value) ? part.read : namedRead(part.value)],
    );
    return (copyOf(root.kind, members) as Read).value as Readonly<Record<string, unknown>>;
  }

  /**
   * Records what `node`'s JSON would be read whole, every node it holds measured already, and
   * copies it where that is within the bounds; every part of it is then within them too.
   */
  #measure(node: Node): void {
    let height = 0;
    let size = 1;
    const values: [string | undefined, Read][] = [];
    for (const part of node.parts) {
      const read = this.#asHeld(part);
      height = Math.max(height, read.facts.height);
      size = sum(size, read.facts.size);
      values.push([part.name, read]);
    }
    node.whole = { height: height + 1, size, whole: values.every(([, read]) => read.facts.whole) };
    node.copy = copyOf(node.kind, values);
  }

  /** `part` as an issue would hold it read whole, a node by what it is read whole. */
  #asHeld(part: Part): Read {
    if (part.read !== undefined) {
      return part.read;
    }
    const node = part.node as Node;
    if (node.cyclic || node.shape !== undefined) {
      return { value: node.shape ?? nameOf(node.value), facts: NAMED };
    }
    return { value: node.copy?.value, facts: node.whole as Facts };
  }

  /**
   * `node` as an issue holds it within `levels` levels: its copy cut to them where it has one, and
   * otherwise each part cut to a level fewer; and named, where what that writes is still past
   * {@link SIZE} values. Whether a value is named for its size is told by the value alone, and not
   * by what was read before it. Only a reading that describes cuts a value.
   */
  cutNode(node: Node, levels: number): Read {
    if (node.cyclic || node.shape !== undefined || levels === 0) {
      return { value: node.shape ?? nameOf(node.value), facts: NAMED };
    }
    if (node.copy !== undefined) {
      return cut(node.copy.value, levels);
    }
    const known = node.cuts.get(levels);
    if (known !== undefined) {
      return known;
    }
    const made = copyOf(node.kind, this.#cutParts(node, levels)) ?? namedRead(node.value);
    node.cuts.set(levels, made);
    return made;
  }

  /** Each part of `node`, cut to a level fewer than `levels`. */
  #cutParts(node: Node, levels: number): [string | undefined, Read][] {
    return node.parts.map((part) => {
      if (part.read === undefined) {
        return [part.name, this.cutNode(part.node as Node, levels - 1)];
      }
      return [part.name, part.read.facts.height < levels ? part.read : cut(part.read.value, levels - 1)];
    });
  }

  /** What `value` is where it is no list, set, map or record still to read, and `undefined` where it is one. */
  #leaf(value: unknown, what: string): Read | undefined {
    if (value === GETTER) {
      return this.#named(`${what} is a getter, which is code and no value an issue's metadata holds`, "getter");
    }
    const kind = metaKindOf(value);
    if (kind === undefined) {
      const unmade = unmadeWords(value);
      return this.#named(
        unmade === undefined
          ? `${what} is ${aNameOf(value)}, which an issue's metadata does not hold`
          : `${what} is ${unmade}: a library built on Raoh and the application using it have to share one`,
        nameOf(value),
      );
    }
    if (typeof value === "string") {
      return value.isWellFormed()
        ? { value, facts: SCALAR }
        : this.#named(`${what} holds an unpaired surrogate, which is no text`, NO_TEXT);
    }
    if (kind === "issues") {
      const issues = heldIssues(value as Issues);
      return { value: issues, facts: issuesFacts(issues) };
    }
    if (!holdsOthers(kind)) {
      return { value, facts: scalarFacts(value, kind) };
    }
    const facts = held.get(value as object);
    return facts === undefined ? undefined : { value, facts };
  }

  /** A reading that admits throws `refusal`, and one that describes gives `name`. */
  #named(refusal: string, name: string): Read {
    this.#refuse(refusal);
    return { value: name, facts: NAMED };
  }

  /** A reading that admits throws `refusal`; one that describes goes on, and names what it refuses. */
  #refuse(refusal: string): void {
    if (this.#mode === "admit") {
      throw new TypeError(refusal);
    }
  }

  #node(value: object, kind: Holder, what: string): Node {
    const node: Node = {
      value,
      kind,
      what,
      parts: [],
      shape: undefined,
      cyclic: false,
      whole: undefined,
      copy: undefined,
      cuts: new Map(),
    };
    this.#nodes.set(value, node);
    return node;
  }

  /** Reads what `node` holds, and gives the lists, sets, maps and records among it not held yet. */
  #reach(node: Node): Node[] {
    const edges: Node[] = [];
    for (const [name, value, what] of this.#partsOf(node)) {
      const read = this.#leaf(value, what);
      let found: Node | undefined;
      if (read === undefined) {
        found = this.#nodes.get(value as object) ?? this.#node(value as object, metaKindOf(value) as Holder, what);
        edges.push(found);
      }
      node.parts.push({ name, value, what, read, node: found });
    }
    return edges;
  }

  /**
   * The values `node` holds, each with its name in a map or a record and the words for it. Where
   * how it holds them puts it outside the model, a reading that admits refuses it, and one that
   * describes names it and reads nothing in it.
   */
  #partsOf(node: Node): [string | undefined, unknown, string][] {
    const { value, kind, what } = node;
    const held = partsOf(value, kind);
    if (held === undefined) {
      return this.#shaped(node, `${what} is a list with a hole, which holds no value`, "list with a hole");
    }
    const parts: [string | undefined, unknown, string][] = [];
    for (const [i, [name, each]] of held.entries()) {
      if (kind === "list" || kind === "set") {
        parts.push([undefined, each, kind === "list" ? `${what} at ${i}` : `a member of ${what}`]);
      } else if (typeof name !== "string") {
        return this.#shaped(
          node,
          `${what} has the key ${nameOf(name)}, and a map an issue holds has text keys`,
          `${nameOf(value)} with a key that is no text`,
        );
      } else if (!name.isWellFormed()) {
        return this.#shaped(
          node,
          `a member name of ${what} holds an unpaired surrogate, which is no text`,
          `${nameOf(value)} with a member name that is no text`,
        );
      } else {
        parts.push([name, each, `${what} ${name}`]);
      }
    }
    return parts;
  }

  #shaped(node: Node, refusal: string, name: string): [] {
    this.#refuse(refusal);
    node.shape = name;
    return [];
  }

}
