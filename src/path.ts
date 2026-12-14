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

/** The deepest a run goes into `lazy` decoders. */
export const LAZY_DEPTH_LIMIT = 128;

/** Whether a value is a `Path` this copy's constructor made, asked of what it holds. */
let isPathHere: (value: object) => boolean;
/** The path a `lazy` decoder hands the decoder within it; the class hands it over in its static block. */
let enteredIn: (path: Path) => Path;
/** A path as an issue keeps it; the class hands it over in its static block. */
let locatedIn: (path: Path) => Path;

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

/**
 * The path a `lazy` decoder at `path` hands the decoder within it: the same location, one `lazy`
 * deeper in the run.
 *
 * @throws {EvaluationLimitExceededError} where the run is already as deep in `lazy` decoders as a
 *   run goes, which stops it
 */
export function enterLazy(path: Path): Path {
  return enteredIn(path);
}

/** `path` without the state of the run it was given in, as an issue and a stopped run keep it. */
export function located(path: Path): Path {
  return locatedIn(path);
}

/**
 * A path into the input, kept as its segments and written as a JSON Pointer only when it is
 * reported, so that a segment is escaped exactly once. Reading back what a path writes gives an
 * equal path.
 *
 * The path a decoder is given also carries the state of the run it is part of: how many `lazy`
 * decoders the run is inside. A child of a path, and a path concatenated to it, is part of the same
 * run; a path made by {@link Path.of} or {@link Path.parse}, and {@link Path.ROOT}, begins a run of
 * its own. Two paths are equal where their segments are, whatever runs they are part of.
 *
 * A path is immutable. Walking down the input makes a child that points at its parent, so a
 * successful decode copies no segments.
 */
export class Path {
  /** The input itself. */
  static readonly ROOT: Path = new Path(token, undefined, undefined, 0);

  readonly #parent: Path | undefined;
  readonly #segment: Segment | undefined;
  /**
   * How many `lazy` decoders the run is inside. Only the path a decoder is given has it read; a
   * parent's is read by nothing, since a path gives out no parent.
   */
  readonly #lazy: number;

  /** Takes a parent this library made and a segment {@link child} checked. */
  private constructor(given: typeof token, parent: Path | undefined, segment: Segment | undefined, lazy: number) {
    privately(given, "Path", "Path.of, Path.parse or child");
    this.#parent = parent;
    this.#segment = segment;
    this.#lazy = lazy;
    madeHere(this, Path);
  }

  static {
    tagged(this, "Path");
    isPathHere = (value) => #lazy in value;
    enteredIn = (path) => {
      if (path.#lazy >= LAZY_DEPTH_LIMIT) {
        throw new EvaluationLimitExceededError(LAZY_DEPTH_LIMIT, located(path));
      }
      return new Path(token, path.#parent, path.#segment, path.#lazy + 1);
    };
    locatedIn = (path) => {
      if (path.#lazy === 0) {
        return path;
      }
      return path.#parent === undefined ? Path.ROOT : new Path(token, path.#parent, path.#segment, 0);
    };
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
      return new Path(token, this, String(segment), this.#lazy);
    }
    return new Path(token, this, text(segment, "a path segment"), this.#lazy);
  }

  /** `relative`, read as starting where this path ends, and part of the run this path is part of. */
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
 * The path an issue holds for `given`: a path this library made, without the state of the run it
 * was given in, or the path of its segments. No class extends `Path`, whose constructor only this
 * library calls, so a path this library made is one `Path` itself made.
 *
 * @throws {TypeError} where `given` carries the name of a path and this copy did not make it
 */
export function heldPath(given: unknown): Path {
  return ofThisCopy(given, Path, "Path") ? located(given) : Path.of(...(elements(given, "a path's segments") as (string | number)[]));
}

/**
 * A run of a decoder stopped before it had an answer, because it would have gone deeper into
 * `lazy` decoders than a run goes: the `lazy` at {@link path} would have been the 129th it is
 * inside, along the chain of calls that reached it.
 *
 * A stopped run says nothing about whether the input conforms, so it is thrown and is not an
 * issue: `recover` does not replace it with its fallback, `oneOf` does not go on to the next
 * candidate, and decoders that gather issues neither gather it nor go on. It ends the whole run.
 */
export class EvaluationLimitExceededError extends Error {
  /** The deepest a run goes into `lazy` decoders. */
  readonly limit: number;
  /** Where the `lazy` the run did not enter is, part of no run. */
  readonly path: Path;

  constructor(limit: number, path: Path) {
    pathArgument(path);
    const at = located(path);
    super(`a run would go deeper than ${limit} lazy decoders at ${at.isRoot ? "the root" : pathText(at)}`);
    this.name = "EvaluationLimitExceededError";
    this.limit = limit;
    this.path = at;
  }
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
 * {@link escaped} writes it with each double quote as `\"`, and a double quote. Read from the
 * opening double quote an escape or a character at a time, the quotation ends at the first double
 * quote that is not part of an escape, so that `"a\\"` quotes `a\`, and the text is read back from
 * it exactly.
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
