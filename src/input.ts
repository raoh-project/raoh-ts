// The values a decoder reads.
//
// The input model is what a JSON text denotes, with every number kept as it is written. A decoder
// reads it from plain JavaScript values: `null`, a boolean, a string, an array, an object (a
// plain object or a `Map` of string keys), and a number as a `JsonNumber`, which `parse` gives and
// which keeps the lexeme. A JavaScript `number` or `bigint` is read as the number it is, which is
// what an adapter that has already converted the text gives: `1.50` read by `JSON.parse` is 1.5,
// and a decimal decoder sees the scale 1. `undefined` is an absent value, at the top as much
// as an object's member.

import { string } from "./arguments.ts";
import { quoted } from "./path.ts";
import { Decimal } from "./decimal.ts";
import { exactlyOf, madeHere, tagged } from "./copy.ts";
import { GETTER, aNameOf, elementAt, entriesOf, entryOf, holds, isMap, isRecord, nameOf, ownProperties, ownProperty } from "./data.ts";

/** A number of the input model: the text it is written with. */
export class JsonNumber {
  readonly lexeme: string;

  constructor(lexeme: string) {
    if (!LEXEME.test(string(lexeme, "a JSON number"))) {
      throw new SyntaxError(`${quoted(lexeme)} is not a JSON number`);
    }
    this.lexeme = lexeme;
    // The lexeme was read as a number once, and no one holding it can make it another text.
    madeHere(this, JsonNumber);
  }

  static {
    tagged(this, "JsonNumber");
  }

  toString(): string {
    return this.lexeme;
  }

  /**
   * The number for `JSON.stringify` to write as this text. Where the engine has no
   * `JSON.rawJSON`, a JavaScript number is given in its place only where the text it is written
   * as denotes the same number; for one it would change, such as an integer beyond 2^53, this
   * throws rather than write another number.
   */
  toJSON(): unknown {
    const raw = (JSON as { rawJSON?: (text: string) => unknown }).rawJSON;
    if (raw !== undefined) {
      return raw(this.lexeme);
    }
    const number = Number(this.lexeme);
    if (!Number.isFinite(number) || Object.is(number, -0) || !sameNumber(String(number), this.lexeme)) {
      throw new RangeError(`${quoted(this.lexeme)} cannot be written as a JavaScript number, and this engine has no JSON.rawJSON`);
    }
    return number;
  }
}

/** Whether the two JSON number texts denote the same number. */
function sameNumber(a: string, b: string): boolean {
  const x = Decimal.parse(a);
  const y = Decimal.parse(b);
  return x !== undefined && y !== undefined && x.compare(y) === 0;
}

const LEXEME = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;

/** The kinds of value of the input model, and `missing` for no value at all. */
export type Kind = "null" | "boolean" | "number" | "string" | "array" | "object" | "missing";

/**
 * The kind of `value`, as an issue's `actual` names it.
 *
 * This is where a JavaScript value is read as a value of the input model, for a decoder and for
 * {@link stringify} alike. A string is one only where it is a sequence of Unicode scalar values;
 * an object is a `Map` of string keys, or an object `Object.prototype.toString` calls `Object`
 * (data.ts `isRecord`): a plain object, or an instance of a class of the program's that gives itself
 * no other name. A value that holds its data elsewhere — a `Date`, a `Set`, a `String` or `Number`
 * object, a typed array, a function — is no value of the input model, and reading it as an object
 * of no members, or of its characters, would read something it is not. A value is read by what it
 * holds and runs no code of the program's (data.ts): a member that is a getter is refused where it
 * is read, and an object whose tag a getter computes is no object of the input model.
 *
 * @throws {TypeError} for a value that is no value of the input model
 */
export function kindOf(value: unknown): Kind {
  if (value === undefined) {
    return "missing";
  }
  if (value === null) {
    return "null";
  }
  switch (typeof value) {
    case "boolean":
      return "boolean";
    case "number":
    case "bigint":
      return "number";
    case "string":
      wellFormed(value);
      return "string";
    case "object":
      if (exactlyOf(value, JsonNumber, "JsonNumber") || exactlyOf(value, Decimal, "Decimal")
        || rawNumber(value) !== undefined) {
        return "number";
      }
      if (Array.isArray(value)) {
        return "array";
      }
      if (isMap(value) || isRecord(value)) {
        return "object";
      }
      throw new TypeError(`${aNameOf(value)} is no value of the input model`);
    default:
      throw new TypeError(`a ${typeof value} is no value of the input model`);
  }
}

/** `text`, refused where it is not a sequence of Unicode scalar values, which no JSON text holds. */
function wellFormed(text: string): string {
  if (!text.isWellFormed()) {
    throw new TypeError(`${quoted(text)} holds an unpaired surrogate, and is no string of the input model`);
  }
  return text;
}

/**
 * The elements of an array of the input model, in order.
 *
 * @throws {TypeError} for an array with a hole, a place no value is at, which no JSON text writes,
 *   and for one with an element that is a getter
 */
export function elementsOf(value: readonly unknown[]): unknown[] {
  const out: unknown[] = [];
  for (let i = 0; i < value.length; i += 1) {
    if (!holds(value, i)) {
      throw new TypeError(`an array with no element at ${i} is no value of the input model`);
    }
    out.push(readable(elementAt(value, i), `the element at ${i}`));
  }
  return out;
}

/** `value`, refused where it is a getter: what a getter gives is what code computes, and no value handed over. */
function readable(value: unknown, what: string): unknown {
  if (value === GETTER) {
    throw new TypeError(`${what} is a getter, which is code and no value of the input model`);
  }
  return value;
}

const isRawJSON = (JSON as { isRawJSON?: (value: unknown) => boolean }).isRawJSON;

/**
 * The text of a number `JSON.rawJSON` made, which is how JavaScript itself carries a number as it
 * is written; `undefined` for any other value.
 *
 * @throws {TypeError} for raw JSON that is not a number, which is no value of the input model
 */
function rawNumber(value: unknown): string | undefined {
  if (isRawJSON === undefined || !isRawJSON(value)) {
    return undefined;
  }
  const text = String(ownProperty(value as object, "rawJSON"));
  if (!LEXEME.test(text)) {
    throw new TypeError(`raw JSON ${quoted(text)} is not a number, and only a number is read from raw JSON`);
  }
  return text;
}

/** The text of a number `JSON.rawJSON` made; `undefined` for any other value, raw JSON of a string included. */
export function rawNumberOf(value: unknown): string | undefined {
  if (isRawJSON === undefined || !isRawJSON(value)) {
    return undefined;
  }
  const text = ownProperty(value as object, "rawJSON");
  return typeof text === "string" && LEXEME.test(text) ? text : undefined;
}

/** Whether `value` is an object of the input model. */
export function isObject(value: unknown): value is object {
  return kindOf(value) === "object";
}

/**
 * The lexeme of a number of the input model; `undefined` for a JavaScript number that no JSON
 * text writes (NaN or an infinity). An integer is written in full, as `BigInt` writes it, so that
 * 1e21 read by `JSON.parse` is still an integer to an integer decoder. A `Decimal` is written at its
 * scale, so that `decimal()` reads back the decimal it is, trailing zeros and all.
 */
export function lexemeOf(value: unknown): string | undefined {
  if (exactlyOf(value, JsonNumber, "JsonNumber")) {
    return value.lexeme;
  }
  if (exactlyOf(value, Decimal, "Decimal")) {
    return value.toString();
  }
  const raw = rawNumber(value);
  if (raw !== undefined) {
    return raw;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return undefined;
    }
    if (Object.is(value, -0)) {
      return "-0";
    }
    return Number.isInteger(value) ? BigInt(value).toString() : String(value);
  }
  return undefined;
}

/**
 * The members of an object of the input model, in order; a member whose value is `undefined` is
 * absent.
 *
 * @throws {TypeError} for a `Map` with a key that is not a string, for a name that is not a
 *   sequence of Unicode scalar values, as no JSON text names a member so, and for a member that is
 *   a getter
 */
export function membersOf(value: object): [string, unknown][] {
  const entries = isMap(value) ? entriesOf(value) : ownProperties(value);
  const out: [string, unknown][] = [];
  for (const [name, member] of entries) {
    if (typeof name !== "string") {
      throw new TypeError(`a Map with the key ${nameOf(name)}, which is not a string, is no object of the input model`);
    }
    if (member !== undefined) {
      out.push([wellFormed(name), readable(member, `the member ${quoted(name)}`)]);
    }
  }
  return out;
}

/**
 * The elements of `value` where it is an array of the input model, in order, read as a decoder
 * reads them; `undefined` where it is a value of another kind. A library built on Raoh reads an
 * array by this, and not again its own way: no element is read by code of the program's, a
 * subclass's `map` or iterator included, and an array a decoder refuses is refused here too.
 *
 * @throws {TypeError} for a value that is no value of the input model, for an array with a hole,
 *   and for one with an element that is a getter
 */
export function asArray(value: unknown): unknown[] | undefined {
  return kindOf(value) === "array" ? elementsOf(value as unknown[]) : undefined;
}

/**
 * The members of `value` where it is an object of the input model, in order, read as a decoder
 * reads them, a member whose value is `undefined` absent; `undefined` where it is a value of
 * another kind. A library built on Raoh reads an object by this, and not again its own way, as
 * {@link asArray} reads an array.
 *
 * @throws {TypeError} for a value that is no value of the input model, for a `Map` with a key that
 *   is not a string, for a name that is not a sequence of Unicode scalar values, and for a member
 *   that is a getter
 */
export function asObject(value: unknown): [string, unknown][] | undefined {
  return kindOf(value) === "object" ? membersOf(value as object) : undefined;
}

/**
 * The member of an object of the input model, or `undefined` where it is absent.
 *
 * @throws {TypeError} for a member that is a getter
 */
export function memberOf(value: object, name: string): unknown {
  if (isMap(value)) {
    return entryOf(value, name);
  }
  return readable(ownProperty(value, name), `the member ${quoted(name)}`);
}

/**
 * Reads a JSON text (RFC 8259) into the input model: every number a {@link JsonNumber} holding its
 * lexeme, and every object a `Map` holding its members in the order written.
 *
 * @throws {SyntaxError} where the text is not JSON, an object repeats a member name, or a string
 *   holds an unpaired surrogate, none of which is in the input model
 */
export function parse(text: string): unknown {
  const reader = new Reader(string(text, "a JSON text"));
  reader.space();
  const value = reader.value(0);
  reader.space();
  if (reader.at < text.length) {
    reader.fail("text after the value");
  }
  return value;
}

/**
 * Writes a value of the input model as JSON text, as {@link parse} reads it back: every number as
 * its lexeme, and every object's members in their order, a `Map`'s as it holds them. This is how
 * a value is handed on to what reads JSON text and not JavaScript values, such as a module across
 * a boundary, without a number rounded or a member moved: `JSON.stringify` writes a `Map` as `{}`
 * and an object's integer-like member names before its others.
 *
 * What it writes, `parse` reads, as the value it was: a value is read as {@link kindOf} reads one,
 * the same way a decoder reads it, so what the input model has no place for is refused here rather
 * than written as text `parse` refuses or as some other value.
 *
 * @throws {TypeError} for `undefined` where a value has to be, a hole in an array, a number that is
 *   NaN or an infinity, a string or member name holding an unpaired surrogate, and any value that
 *   is no value of the input model
 * @throws {RangeError} for a value whose text, its shared parts written wherever they are held, is
 *   longer than a string can be
 */
export function stringify(value: unknown): string {
  try {
    return textOf(value, 0, new Map()).text;
  } catch (e) {
    // What a value shares can make a text longer than a string the engine holds, which it says
    // with a RangeError of its own; the depth is bounded, so the stack is not what ran out.
    if (e instanceof RangeError) {
      throw new RangeError("the JSON text of the value is longer than a string can be", { cause: e });
    }
    throw e;
  }
}

/** The text of an array or object, and how many levels of arrays and objects nest within it. */
interface Written {
  readonly text: string;
  readonly height: number;
}

/**
 * The text of `value`, at `depth` in the whole. An array or object held in many places is written
 * once, its text kept in `written`: what it writes depends on what it holds alone, and where it is
 * held decides only whether it nests too deep. So a value that shares its parts is written in time
 * that grows with its parts and the length of its text, not with the places they are held.
 */
function textOf(value: unknown, depth: number, written: Map<object, Written>): Written {
  if (depth > DEPTH) {
    throw new TypeError(`nesting deeper than ${DEPTH}`);
  }
  switch (kindOf(value)) {
    case "missing":
      throw new TypeError("an absent value has no JSON text");
    case "null":
      return { text: "null", height: 0 };
    case "boolean":
      return { text: value ? "true" : "false", height: 0 };
    case "string":
      return { text: JSON.stringify(value), height: 0 };
    case "number": {
      const lexeme = lexemeOf(value);
      if (lexeme === undefined) {
        throw new TypeError(`${String(value)} is in no JSON text`);
      }
      return { text: lexeme, height: 0 };
    }
    default: {
      const kept = written.get(value as object);
      if (kept !== undefined) {
        if (depth + kept.height > DEPTH) {
          throw new TypeError(`nesting deeper than ${DEPTH}`);
        }
        return kept;
      }
      const made = containerText(value as object, depth, written);
      written.set(value as object, made);
      return made;
    }
  }
}

/** The text of `value`, an array or an object of the input model, at `depth`. */
function containerText(value: object, depth: number, written: Map<object, Written>): Written {
  const parts: string[] = [];
  let height = 0;
  if (Array.isArray(value)) {
    for (const item of elementsOf(value)) {
      const part = textOf(item, depth + 1, written);
      parts.push(part.text);
      height = Math.max(height, part.height + 1);
    }
    return { text: `[${parts.join(",")}]`, height };
  }
  for (const [name, member] of membersOf(value)) {
    const part = textOf(member, depth + 1, written);
    parts.push(`${JSON.stringify(name)}:${part.text}`);
    height = Math.max(height, part.height + 1);
  }
  return { text: `{${parts.join(",")}}`, height };
}

/**
 * How deep arrays and objects may nest before the text is refused rather than the stack
 * overflowing, and how many `lazy` decoders deep an issue says a value. It is the reader's own
 * bound, apart from how deep a run goes into `lazy` decoders.
 */
export const DEPTH = 1000;

class Reader {
  readonly text: string;
  at = 0;

  constructor(text: string) {
    this.text = text;
  }

  fail(what: string): never {
    throw new SyntaxError(`not JSON: ${what} at ${this.at}`);
  }

  space(): void {
    while (this.at < this.text.length) {
      const c = this.text.charCodeAt(this.at);
      if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) {
        return;
      }
      this.at += 1;
    }
  }

  value(depth: number): unknown {
    if (depth > DEPTH) {
      this.fail(`nesting deeper than ${DEPTH}`);
    }
    const c = this.text[this.at];
    switch (c) {
      case "{":
        return this.object(depth);
      case "[":
        return this.array(depth);
      case '"':
        return this.string();
      case "t":
        return this.word("true", true);
      case "f":
        return this.word("false", false);
      case "n":
        return this.word("null", null);
      default:
        if (c === "-" || (c !== undefined && c >= "0" && c <= "9")) {
          return this.number();
        }
        // The character whole, both halves of a surrogate pair.
        return this.fail(c === undefined ? "the end of the text" : quoted(String.fromCodePoint(this.text.codePointAt(this.at) as number)));
    }
  }

  word<T>(word: string, value: T): T {
    if (!this.text.startsWith(word, this.at)) {
      this.fail("an unknown word");
    }
    this.at += word.length;
    return value;
  }

  number(): JsonNumber {
    NUMBER_AT.lastIndex = this.at;
    const read = NUMBER_AT.exec(this.text);
    if (read === null) {
      this.fail("a malformed number");
    }
    this.at += read[0].length;
    return new JsonNumber(read[0]);
  }

  string(): string {
    this.at += 1;
    let out = "";
    let from = this.at;
    for (;;) {
      const c = this.text.charCodeAt(this.at);
      if (Number.isNaN(c)) {
        this.fail("an unterminated string");
      }
      if (c === 0x22) {
        out += this.text.slice(from, this.at);
        this.at += 1;
        break;
      }
      if (c < 0x20) {
        this.fail("a control character in a string");
      }
      if (c === 0x5c) {
        out += this.text.slice(from, this.at);
        out += this.escape();
        from = this.at;
        continue;
      }
      this.at += 1;
    }
    if (!out.isWellFormed()) {
      this.fail("a string holding an unpaired surrogate");
    }
    return out;
  }

  escape(): string {
    const c = this.text[this.at + 1];
    this.at += 2;
    switch (c) {
      case '"':
        return '"';
      case "\\":
        return "\\";
      case "/":
        return "/";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "u": {
        const hex = this.text.slice(this.at, this.at + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          this.fail("a malformed \\u escape");
        }
        this.at += 4;
        return String.fromCharCode(Number.parseInt(hex, 16));
      }
      default:
        return this.fail("an unknown escape");
    }
  }

  array(depth: number): unknown[] {
    this.at += 1;
    const out: unknown[] = [];
    this.space();
    if (this.text[this.at] === "]") {
      this.at += 1;
      return out;
    }
    for (;;) {
      this.space();
      out.push(this.value(depth + 1));
      this.space();
      const c = this.text[this.at];
      this.at += 1;
      if (c === "]") {
        return out;
      }
      if (c !== ",") {
        this.at -= 1;
        this.fail("an array not closed");
      }
    }
  }

  object(depth: number): Map<string, unknown> {
    this.at += 1;
    const out = new Map<string, unknown>();
    this.space();
    if (this.text[this.at] === "}") {
      this.at += 1;
      return out;
    }
    for (;;) {
      this.space();
      if (this.text[this.at] !== '"') {
        this.fail("a member without a name");
      }
      const name = this.string();
      if (out.has(name)) {
        this.fail(`the member ${quoted(name)} twice`);
      }
      this.space();
      if (this.text[this.at] !== ":") {
        this.fail("a member name without a colon");
      }
      this.at += 1;
      this.space();
      out.set(name, this.value(depth + 1));
      this.space();
      const c = this.text[this.at];
      this.at += 1;
      if (c === "}") {
        return out;
      }
      if (c !== ",") {
        this.at -= 1;
        this.fail("an object not closed");
      }
    }
  }
}

const NUMBER_AT = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
