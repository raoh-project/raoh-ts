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
// in text each part that is no such value or goes past a bound. What either makes of a value
// depends on that value alone, and not on where it is reached from or in what order its parts are
// read: a part is either held whole or named, by what the part is.

import { isExactly, unmadeWords } from "./copy.ts";
import {
  GETTER,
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
import { Float } from "./float.ts";
import { JsonNumber, rawNumberOf } from "./input.ts";
import { Issues, heldIssues, issuesOf } from "./issue.ts";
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
type Holder = "list" | "set" | "map" | "record";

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
  if (isExactly(value, ValueSet) || isSet(value)) {
    return "set";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  if (isMap(value)) {
    return "map";
  }
  return isPlainObject(value) ? "record" : undefined;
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
    throw new TypeError(`an issue's metadata is a record of named values, not a ${nameOf(meta)}`);
  }
  return new Reading("admit").read(meta, "an issue's metadata") as Readonly<Record<string, unknown>>;
}

/**
 * `meta`, metadata this library makes of what a decoder read, as an issue holds it: each value in
 * it as {@link described} holds it, so that a decoder's issue is made whatever the input, and is one
 * whose JSON stays within the bounds.
 */
export function describedMeta(meta: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return new Reading("describe").read(meta, "an issue's metadata") as Readonly<Record<string, unknown>>;
}

/**
 * `value`, a value a decoder gave, as an issue's metadata holds it: each part that is a value of
 * the model as it is, and each other part named in text. A part that is no value of the model is
 * named as JavaScript names it (`Date`, `function`, `Point`); a getter is named `getter`; a list,
 * set, map or record that holds itself, or that is part of one that holds it, by its name, wherever
 * it is reached; one whose JSON nests {@link HEIGHT} levels or more, or would take its holder's past
 * {@link SIZE} values, by its name; a string with an unpaired surrogate, a record with a member name
 * that has one, a list with a hole, and a `Map` with a key that is no text, by what each is. A set
 * any part of which is named is held as a list, since two members named alike are two members
 * still. It never throws, and what it gives an issue takes as it is.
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
    throw new TypeError(`${what} is a ${nameOf(value)}, which is no number, string or temporal value`);
  }
  new Reading("admit").read(value, what);
  return value;
}

/**
 * What an issue's JSON writes of `issues`, held among a `one_of_failed`'s candidates: each issue an
 * object of its path, code, message and metadata.
 */
function issuesFacts(issues: Issues): Facts {
  const known = held.get(issues);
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
  held.set(issues, found);
  return found;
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
  /** The nodes among its parts. */
  edges: Node[];
  index: number;
  low: number;
  onStack: boolean;
  /** Whether it holds itself, or is part of a value that holds it. */
  cyclic: boolean;
  /** What its JSON would be, read whole: no part named for a bound. */
  whole: Facts | undefined;
  /** It as an issue holds it, read where it is the value read; a part is held whole or named. */
  copy: Read | undefined;
}

/**
 * One reading of a value into the form an issue holds: one that admits, refusing with a
 * `TypeError` what is not a value of the model; or one that describes, naming it.
 *
 * It reads each list, set, map and record once, whatever holds it in how many places, and then
 * decides from what it read alone: which of them hold themselves (the strongly connected parts of
 * what holds what), and, from the innermost out, how deep each nests and how much it writes. A part
 * is held whole where it holds nothing that holds itself and its JSON fits where it is, and is
 * otherwise named, so what is made of a value depends on the value alone. Nothing is read twice,
 * and nothing is read by recursion, so a value nested however deep is read in time and stack that
 * grow with what it holds.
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
      return leaf.value;
    }
    const root = this.#node(value as object, metaKindOf(value) as Holder, what);
    this.#discover(root);
    for (const component of this.#components(root)) {
      const cyclic = component.length > 1 || component[0]?.edges.includes(component[0]) === true;
      for (const node of component) {
        node.cyclic = cyclic;
        if (cyclic) {
          this.#refuse(`${node.what} holds itself, which no copy of it can`);
        } else if (node.shape === undefined) {
          this.#build(node);
        }
      }
    }
    if (root.shape !== undefined) {
      return root.shape;
    }
    if (root.cyclic) {
      return nameOf(root.value);
    }
    const made = root.copy as Read;
    if (made.facts.size > SIZE) {
      this.#refuse(`${what} holds more than ${SIZE} values as an issue writes them`);
    }
    return made.value;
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
          ? `${what} is a ${nameOf(value)}, which an issue's metadata does not hold`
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
      return { value, facts: SCALAR };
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
      edges: [],
      index: -1,
      low: 0,
      onStack: false,
      cyclic: false,
      whole: undefined,
      copy: undefined,
    };
    this.#nodes.set(value, node);
    return node;
  }

  /** Reads what each list, set, map and record reachable from `root` holds, once each. */
  #discover(root: Node): void {
    const pending = [root];
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      for (const [name, value, what] of this.#partsOf(node)) {
        const read = this.#leaf(value, what);
        let found: Node | undefined;
        if (read === undefined) {
          found = this.#nodes.get(value as object);
          if (found === undefined) {
            found = this.#node(value as object, metaKindOf(value) as Holder, what);
            pending.push(found);
          }
          node.edges.push(found);
        }
        node.parts.push({ name, value, what, read, node: found });
      }
    }
  }

  /**
   * The values `node` holds, each with its name in a map or a record and the words for it. Where
   * how it holds them puts it outside the model, a reading that admits refuses it, and one that
   * describes names it and reads nothing in it.
   */
  #partsOf(node: Node): [string | undefined, unknown, string][] {
    const { value, kind, what } = node;
    const parts: [string | undefined, unknown, string][] = [];
    switch (kind) {
      case "list": {
        const list = value as readonly unknown[];
        if (hasHole(list)) {
          return this.#shaped(node, `${what} is a list with a hole, which holds no value`, "list with a hole");
        }
        for (let i = 0; i < list.length; i += 1) {
          parts.push([undefined, elementAt(list, i), `${what} at ${i}`]);
        }
        return parts;
      }
      case "set":
        for (const member of eachSetMember(value)) {
          parts.push([undefined, member, `a member of ${what}`]);
        }
        return parts;
      case "map":
      case "record":
        for (const [name, each] of eachMember(value, kind)) {
          if (typeof name !== "string") {
            return this.#shaped(
              node,
              `${what} has the key ${nameOf(name)}, and a map an issue holds has text keys`,
              `${nameOf(value)} with a key that is no text`,
            );
          }
          if (!name.isWellFormed()) {
            return this.#shaped(
              node,
              `a member name of ${what} holds an unpaired surrogate, which is no text`,
              `${nameOf(value)} with a member name that is no text`,
            );
          }
          parts.push([name, each, `${what} ${name}`]);
        }
        return parts;
    }
  }

  #shaped(node: Node, refusal: string, name: string): [] {
    this.#refuse(refusal);
    node.shape = name;
    return [];
  }

  /**
   * The strongly connected parts of what holds what, from `root`, each after every part it holds:
   * Tarjan's algorithm, walked with a stack of its own.
   */
  #components(root: Node): Node[][] {
    const out: Node[][] = [];
    const stack: Node[] = [];
    let index = 0;
    const enter = (node: Node): void => {
      node.index = index;
      node.low = index;
      index += 1;
      stack.push(node);
      node.onStack = true;
    };
    enter(root);
    const walk: { node: Node; next: number }[] = [{ node: root, next: 0 }];
    while (walk.length > 0) {
      const top = walk[walk.length - 1] as { node: Node; next: number };
      const { node } = top;
      if (top.next < node.edges.length) {
        const child = node.edges[top.next] as Node;
        top.next += 1;
        if (child.index < 0) {
          enter(child);
          walk.push({ node: child, next: 0 });
        } else if (child.onStack) {
          node.low = Math.min(node.low, child.index);
        }
        continue;
      }
      walk.pop();
      const parent = walk[walk.length - 1];
      if (parent !== undefined) {
        parent.node.low = Math.min(parent.node.low, node.low);
      }
      if (node.low === node.index) {
        const component: Node[] = [];
        let member: Node;
        do {
          member = stack.pop() as Node;
          member.onStack = false;
          component.push(member);
        } while (member !== node);
        out.push(component);
      }
    }
    return out;
  }

  /**
   * `part` read whole: what it is held as and what its JSON would be with no part of it named for a
   * bound. A part that holds itself, or is held outside the model, is named.
   */
  #whole(part: Part): Read {
    if (part.read !== undefined) {
      return part.read;
    }
    const node = part.node as Node;
    if (node.cyclic || node.shape !== undefined) {
      return { value: node.shape ?? nameOf(node.value), facts: NAMED };
    }
    return { value: (node.copy as Read).value, facts: node.whole as Facts };
  }

  /**
   * Makes `node`'s copy, every node it holds made already, and records what its JSON would be read
   * whole. A part is held whole where its JSON read whole nests less than {@link HEIGHT} levels and
   * keeps what the copy writes within {@link SIZE} values; otherwise a reading that admits refuses
   * it, and one that describes names it. Every part of a part held whole is held whole too, as it
   * nests less and writes no more, so whatever holds a node holds the copy of it that is the node
   * read whole; the copy that names a part is the one only the value read itself is held as.
   */
  #build(node: Node): void {
    let wholeHeight = 0;
    let wholeSize = 1;
    let height = 0;
    let size = 1;
    let whole = true;
    const values: [string | undefined, unknown][] = [];
    for (const part of node.parts) {
      const read = this.#whole(part);
      const { facts } = read;
      wholeHeight = Math.max(wholeHeight, facts.height);
      wholeSize = sum(wholeSize, facts.size);
      let kept = read;
      if (facts.height >= HEIGHT) {
        this.#refuse(`${part.what} nests ${HEIGHT} levels or more as an issue writes it`);
        kept = { value: nameOf(part.value), facts: NAMED };
      } else if (facts.height > 0 && sum(size, facts.size) > SIZE) {
        this.#refuse(`${part.what} takes what an issue writes past ${SIZE} values`);
        kept = { value: nameOf(part.value), facts: NAMED };
      }
      height = Math.max(height, kept.facts.height);
      size = sum(size, kept.facts.size);
      whole &&= kept.facts.whole;
      values.push([part.name, kept.value]);
    }
    const facts: Facts = { height: height + 1, size, whole };
    const copy = this.#copy(node.kind, values, whole);
    held.set(copy, facts);
    node.copy = { value: copy, facts };
    node.whole = { height: wholeHeight + 1, size: wholeSize, whole: facts.whole };
  }

  #copy(kind: Holder, values: readonly [string | undefined, unknown][], whole: boolean): object {
    switch (kind) {
      case "list":
        return Object.freeze(values.map(([, value]) => value));
      case "set":
        // A set's members are told apart by what they hold; a member named in its place is not
        // what it was, and two named alike are still two.
        return whole ? ValueSet.of(values.map(([, value]) => value)) : Object.freeze(values.map(([, value]) => value));
      case "map":
      case "record": {
        const out: Record<string, unknown> = {};
        for (const [name, value] of values) {
          Object.defineProperty(out, name as string, { value, enumerable: true });
        }
        return Object.freeze(out);
      }
    }
  }
}
