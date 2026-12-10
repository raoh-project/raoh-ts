// Where in the input an issue is.

import { madeHere, ofThisCopy, privately, tagged, token } from "./copy.ts";
import { elements, string, text } from "./arguments.ts";
import { inWords } from "./data.ts";

/**
 * A step into the input: a reference token of a JSON Pointer (RFC 6901). It is the name of an
 * object's member or the index of an array's element, written in decimal; which one is for the
 * value it is applied to to say, as RFC 6901 has it, so a path holds the text and nothing more.
 */
export type Segment = string;

/** Reads how deep a `Path` is; the class hands it over in its static block. */
let depthIn: (path: Path) => number;
/** Whether a value is a `Path` this copy's constructor made, asked of what it holds. */
let isPathHere: (value: object) => boolean;

/**
 * Refuses `value` unless it is a path this copy made, before anything of it is read: where a
 * decoder, a field or an issue is handed a path from outside the library, which is every place a
 * class of the program's calls one with the path it was given.
 *
 * @throws {TypeError} where it is none
 */
export function pathArgument(value: unknown): asserts value is Path {
  if (typeof value !== "object" || value === null || !isPathHere(value)) {
    thisCopys(value as Path);
  }
}

/** How many segments `path`, a path this library made, has. */
export function depthOf(path: Path): number {
  return depthIn(path);
}

/** Reads the parent of a `Path`; the class hands it over in its static block. */
let parentIn: (path: Path) => Path | undefined;

/**
 * Whether `path` is `ancestor` or below it, `steps` segments further down: a path equal to
 * `ancestor` reached by walking up. A decoder that makes a child of the path it was given reaches
 * that very path; one that makes its paths anew reaches an equal one.
 */
export function isBelow(path: Path, ancestor: Path, steps: number): boolean {
  let at: Path | undefined = path;
  for (let i = 0; i < steps && at !== undefined; i += 1) {
    at = parentIn(at);
  }
  return at !== undefined && (at === ancestor || at.equals(ancestor));
}

/**
 * A path into the input, kept as its segments and written as a JSON Pointer only when it is
 * reported, so that a segment is escaped exactly once. A path holds what its pointer writes and
 * no more, so reading back what it writes gives the same path.
 *
 * A path is immutable. Walking down the input makes a child that points at its parent, so a
 * successful decode copies no segments.
 */
export class Path {
  /** The input itself. */
  static readonly ROOT: Path = new Path(token, undefined, undefined);

  readonly #parent: Path | undefined;
  readonly #segment: Segment | undefined;
  /** How many segments the path has: how deep in the input what it points at is. */
  readonly #depth: number;

  /** Takes a parent this library made and a segment {@link child} checked. */
  private constructor(given: typeof token, parent: Path | undefined, segment: Segment | undefined) {
    privately(given, "Path", "Path.of, Path.parse or child");
    this.#parent = parent;
    this.#segment = segment;
    this.#depth = parent === undefined ? 0 : parent.#depth + 1;
    madeHere(this, Path);
  }

  static {
    tagged(this, "Path");
    depthIn = (path) => path.#depth;
    isPathHere = (value) => #depth in value;
    parentIn = (path) => path.#parent;
  }

  /** The path of the given segments, from the root; an index is its decimal text. */
  static of(...segments: readonly (string | number)[]): Path {
    let path = Path.ROOT;
    for (const segment of segments) {
      path = path.child(segment);
    }
    return path;
  }

  /**
   * The path a JSON Pointer writes, each reference token unescaped and kept as its text.
   *
   * @throws {SyntaxError} when the text is not a JSON Pointer
   */
  static parse(pointer: string): Path {
    if (string(pointer, "a JSON Pointer") === "") {
      return Path.ROOT;
    }
    if (!pointer.startsWith("/")) {
      throw new SyntaxError(`${JSON.stringify(pointer)} is not a JSON Pointer`);
    }
    let path = Path.ROOT;
    for (const written of pointer.slice(1).split("/")) {
      if (/~(?![01])/.test(written)) {
        throw new SyntaxError(`${JSON.stringify(pointer)} has a ~ that is not ~0 or ~1`);
      }
      path = path.child(written.replaceAll("~1", "/").replaceAll("~0", "~"));
    }
    return path;
  }

  /**
   * The path one step below this one. An index is held as its decimal text, the token a
   * pointer writes for it.
   *
   * @throws {RangeError} for a number that is not an index: negative, fractional, or beyond
   *   the integers a JavaScript number holds exactly
   * @throws {TypeError} for a segment that is neither a number nor text
   */
  child(segment: string | number): Path {
    if (typeof segment === "number") {
      if (!(Number.isSafeInteger(segment) && segment >= 0)) {
        throw new RangeError(`${segment} is not an array index`);
      }
      return new Path(token, this, String(segment));
    }
    return new Path(token, this, text(segment, "a path segment"));
  }

  /** `relative`, read as starting where this path ends. */
  concat(relative: Path): Path {
    thisCopys(relative);
    let path: Path = this;
    for (const segment of relative.segments()) {
      path = path.child(segment);
    }
    return path;
  }

  /** Whether this is the input itself. */
  get isRoot(): boolean {
    return this.#parent === undefined;
  }

  /** The segments from the root. */
  segments(): Segment[] {
    const out: Segment[] = [];
    for (let at: Path = this; at.#parent !== undefined; at = at.#parent) {
      out.push(at.#segment as Segment);
    }
    return out.reverse();
  }

  /** Whether the two paths have the same segments. */
  equals(other: Path): boolean {
    thisCopys(other);
    let a: Path | undefined = this;
    let b: Path | undefined = other;
    while (a !== undefined && b !== undefined) {
      if (a === b) {
        return true;
      }
      if (a.#segment !== b.#segment) {
        return false;
      }
      a = a.#parent;
      b = b.#parent;
    }
    return a === b;
  }

  /** The path as a JSON Pointer: `""` for the root, `/items/0/name` below it. */
  toString(): string {
    return this.segments()
      .map((segment) => `/${segment.replaceAll("~", "~0").replaceAll("/", "~1")}`)
      .join("");
  }

  toJSON(): string {
    return this.toString();
  }
}

/**
 * The path an issue holds for `given`: a path this library made, or the path of its segments. No
 * class extends `Path`, whose constructor only this library calls, so a path this library made is
 * one `Path` itself made.
 *
 * @throws {TypeError} where `given` carries the name of a path and this copy did not make it
 */
export function heldPath(given: unknown): Path {
  return ofThisCopy(given, Path, "Path") ? given : Path.of(...(elements(given, "a path's segments") as (string | number)[]));
}

/**
 * The characters a line of a log or an exception's message writes as escapes: a backslash, the
 * control characters, the line and paragraph separators, the twelve characters of the Unicode
 * property Bidi_Control, and an unpaired surrogate, which no text of the input model holds and an
 * exception's message about such text shows.
 */
const ESCAPED = /[\\\u0000-\u001f\u007f-\u009f\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/gu;

const SHORT_ESCAPES: Readonly<Record<string, string>> = { "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" };

/**
 * `text` as a line of a log or an exception's message writes it: `\\`, `\t`, `\n` and `\r`, the
 * other escaped characters as `\u{` and `}` around the code point in lowercase hexadecimal, and
 * every other character as it is. No text from the input can make one line read as two, or embed,
 * override or isolate a direction, or place a directional mark. The escapes keep the logical text,
 * the characters a program reads from the line, not what a viewer shows: every character outside
 * the escapes keeps its own direction, right-to-left letters and characters that show nothing
 * alike, so a viewer can still show a line in another order than its characters.
 */
export function escaped(text: string): string {
  return text.replace(ESCAPED, (c) => SHORT_ESCAPES[c] ?? `\\u{${(c.codePointAt(0) as number).toString(16)}}`);
}

/**
 * `text` as an exception's message quotes text from the input: a double quote, the text as
 * {@link escaped} writes it with each double quote as `\"`, and a double quote. The quotation ends
 * at the first double quote not written as `\"`, and the text is read back from it exactly.
 */
export function quoted(text: string): string {
  return `"${escaped(text).replaceAll('"', '\\"')}"`;
}

/**
 * The text of `path` in a line of a log or an exception's message: `(root)` for the root, and
 * otherwise its JSON Pointer, escaped as {@link escaped} does with `:` as `\u{3a}` besides, so that
 * the first colon of a line ends its path.
 */
export function pathText(path: Path): string {
  return path.isRoot ? "(root)" : escaped(path.toString()).replaceAll(":", "\\u{3a}");
}

/** `path`, refused where another copy of the library made it. */
function thisCopys(path: Path): void {
  if (!ofThisCopy(path, Path, "Path")) {
    throw new TypeError(`${inWords(path)} is not a Path`);
  }
}
