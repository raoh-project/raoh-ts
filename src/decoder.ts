// A value that describes how to read an input, and the ways decoders compose.

import { message as givenMessage, string } from "./arguments.ts";
import { inWords } from "./data.ts";
import { DEPTH, parse } from "./input.ts";
import { Issue, Issues, type Result, failed, ok } from "./issue.ts";
import { INVALID_FORMAT_DEPTH, INVALID_FORMAT_JSON } from "./messages.ts";
import { described } from "./metadata.ts";
import { Path, depthOf } from "./path.ts";

/** How a decoder reads an input at a path. */
export type Run<T> = (input: unknown, path: Path) => Result<T>;

/** Reads how a decoder this library made reads; each class hands it over in its static block. */
let runOfChain: <T>(chain: Chain<T>) => Run<T>;
let runOfAround: <T>(around: Around<T>) => Run<T>;

/**
 * How `decoder` reads, as a decoder that holds it calls it. Where this library made `decoder` and its
 * class reads as the library's does, that is how it reads, called with no call of `decodeAt` in
 * between, so that each decoder a level of the input passes through costs the stack one call; a
 * decoder of any other class is called through its `decodeAt`.
 */
export function readerOf<T>(decoder: Decoder<T>): Run<T> {
  if (decoder instanceof Chain && decoder.decodeAt === Chain.prototype.decodeAt) {
    return runOfChain(decoder);
  }
  if (decoder instanceof Around && decoder.decodeAt === Around.prototype.decodeAt) {
    return runOfAround(decoder);
  }
  return decoder.decodeAt.bind(decoder);
}

/**
 * One {@link Decoder.metaValue} of a value made of others. `depth` is how many {@link lazy}
 * decoders it is within now. `said` is what it made so far of each value, by the decoder that made
 * it and the depth it was made at: a value held in many places is made once for each decoder that
 * says it, as two decoders may say one value two ways, a float32 and a float64, and once for each
 * depth, since a lazy decoder says nothing below the bound of depth.
 */
export interface MetaReading {
  readonly said: Map<object, Map<Decoder<unknown>, Map<number, unknown>>>;
  depth: number;
}

/**
 * What `decoder` says of `value` within `reading`: a decoder of another copy of the library, which
 * knows no reading of this one's, says it with its `metaValue`.
 */
export function saidWithin<T>(decoder: Decoder<T>, value: T, reading: MetaReading): unknown {
  return decoder instanceof Decoder ? decoder[metaWithin](value, reading) : (decoder as Decoder<T>).metaValue(value);
}

/** A reading no decoder has said anything in yet. */
export function newReading(): MetaReading {
  return { said: new Map(), depth: 0 };
}

/** The method a decoder says a value with within a {@link MetaReading}; this library's alone. */
export const metaWithin: unique symbol = Symbol("metaValue within a reading");

/**
 * Reads a value of the input model into a `T`, or says everything that kept it from being one.
 *
 * What a decoder gives depends on the input alone, so a decoder can be kept and shared. An absent
 * value is `undefined`: a missing member of an object is handed to its decoder as `undefined`,
 * and decoders tell it from `null` where they say so.
 */
export abstract class Decoder<T> {
  /** Reads `input`, which is at `path` in what is being decoded; every issue is at a path below it. */
  abstract decodeAt(input: unknown, path: Path): Result<T>;

  /**
   * A value this decoder gives, as an issue's metadata holds it. A float decoder's value is held
   * with its width, so that the message writes it as a float of that width; every other value is
   * held as it is where it is a value of the model, and otherwise by its name, as a function given
   * to the decoder may have made it anything.
   */
  metaValue(value: T): unknown {
    return described(value);
  }

  /**
   * {@link metaValue} within `reading`, where a decoder of this library that holds others says a
   * value made of others: what this decoder says is what its `metaValue` says.
   */
  [metaWithin](value: T, _reading: MetaReading): unknown {
    return this.metaValue(value);
  }

  /** Reads `input` as the whole of what is being decoded. */
  decode(input: unknown): Result<T> {
    return this.decodeAt(input, Path.ROOT);
  }

  /**
   * Reads a JSON text: its numbers as written, its members in order. Text that is not JSON gives
   * `invalid_format` under the message key `invalid_format.json`, at the root.
   */
  decodeJson(text: string): Result<T> {
    string(text, "a JSON text");
    let input: unknown;
    try {
      input = parse(text);
    } catch (e) {
      if (e instanceof SyntaxError) {
        return failed(new Issue("invalid_format", { messageKey: INVALID_FORMAT_JSON }));
      }
      throw e;
    }
    return this.decode(input);
  }

  /** A decoder giving what `f` makes of this one's value. */
  map<U>(f: (value: T) => U): Decoder<U> {
    const reads = readerOf(this);
    return decoder((input, path) => {
      const read = reads(input, path);
      return read.issues === undefined ? ok(f(read.value)) : read;
    });
  }

  /**
   * A decoder giving what `f` makes of this one's value, which may be a failure: a rule that
   * relates the parts of a value, checked once they exist. The paths of the issues `f` gives are
   * read as relative to where this decoder is.
   */
  flatMap<U>(f: (value: T) => Result<U>): Decoder<U> {
    const reads = readerOf(this);
    return decoder((input, path) => {
      const read = reads(input, path);
      if (read.issues !== undefined) {
        return read;
      }
      const made = f(read.value);
      return made.issues === undefined ? made : failed(made.issues.under(path));
    });
  }

  /**
   * This decoder, failing with `issue` where `predicate` does not hold of its value. The issue is
   * given at this decoder's path, or below it where it has a path of its own.
   */
  refine(predicate: (value: T) => boolean, issue: Issue | ((value: T) => Issue)): Decoder<T> {
    return this.flatMap((value) => (predicate(value) ? ok(value) : failed(typeof issue === "function" ? issue(value) : issue)));
  }

  /** A decoder giving `null` for a JSON null, and reading anything else, absence included, with this one. */
  nullable(): Decoder<T | null> {
    return nullable(this);
  }

  /** A decoder giving `fallback` for a JSON null or an absent value, and reading anything else with this one. */
  withDefault(fallback: T): Decoder<T> {
    return withDefault(this, fallback);
  }

  /** This decoder, giving `fallback` instead of any failure. */
  recover(fallback: T): Decoder<T> {
    return recover(this, fallback);
  }

  /** This decoder, giving what `f` makes of the issues instead of any failure. */
  recoverWith(f: (issues: Issues) => T): Decoder<T> {
    return recoverWith(this, f);
  }
}

/** A decoder that reads as `run` does. */
export function decoder<T>(run: Run<T>): Decoder<T> {
  return new Chain(run);
}

/**
 * A decoder made of how it reads, to which checks are added one after another: each runs only
 * where everything before it succeeded, and the decoder it makes is of the same class, so that
 * the checks of that class can follow it.
 */
export class Chain<T> extends Decoder<T> {
  readonly #run: Run<T>;

  constructor(run: Run<T>) {
    super();
    this.#run = run;
  }

  static {
    runOfChain = (chain) => chain.#run;
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    return this.#run(input, path);
  }

  /** A decoder of this class that reads as `run` does. */
  protected derive(run: Run<T>): this {
    return new (this.constructor as new (run: Run<T>) => this)(run);
  }

  /**
   * This decoder, then `test` of its value: the issue it gives, at this decoder's path, with
   * `message` as its sentence where one is given.
   */
  protected check(test: (value: T) => Issue | undefined, message?: string): this {
    return this.derive(this.then(test, message));
  }

  /** How this decoder reads, then `test` of its value. */
  protected then(test: (value: T) => Issue | undefined, message?: string): Run<T> {
    return this.convert((value) => {
      const issue = test(value);
      return issue === undefined ? ok(value) : failed(issue);
    }, message);
  }

  /**
   * How this decoder reads, then what `f` makes of its value: the issues it gives at this
   * decoder's path, each with `message` as its sentence where one is given.
   */
  protected convert<U>(f: (value: T) => Result<U>, given?: string): Run<U> {
    const message = givenMessage(given);
    const reads = readerOf(this);
    return (input, path) => {
      const read = reads(input, path);
      if (read.issues !== undefined) {
        return read;
      }
      const made = f(read.value);
      if (made.issues === undefined) {
        return made;
      }
      const issues = message === undefined ? made.issues.list : made.issues.list.map((issue) => issue.withMessage(message));
      return failed(new Issues(issues).under(path));
    };
  }
}

/** A decoder that reads as `run` does and gives values of `inner`'s kind, which it holds as metadata as `inner` does. */
class Around<T> extends Decoder<T> {
  readonly #run: Run<T>;
  readonly #inner: Decoder<NonNullable<T>>;

  constructor(inner: Decoder<NonNullable<T>>, run: Run<T>) {
    super();
    this.#inner = inner;
    this.#run = run;
  }

  static {
    runOfAround = (around) => around.#run;
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    return this.#run(input, path);
  }

  metaValue(value: T): unknown {
    return value === null || value === undefined ? value : this.#inner.metaValue(value);
  }

  [metaWithin](value: T, reading: MetaReading): unknown {
    return value === null || value === undefined ? value : saidWithin(this.#inner, value, reading);
  }
}

/**
 * A decoder that reads with the decoder `make` gives, which it asks for the first time it is used:
 * a decoder that holds itself, for an input that nests without a fixed depth.
 *
 * A decoder that holds itself reads the input one call within another, so how deep it reads is
 * bounded, as `parse` bounds the text it reads: a value it reaches more than 1000 levels down gives
 * `invalid_format` there, under the message key `invalid_format.depth`, rather than the stack
 * overflowing. A lazy decoder that reads the same input at the same place within itself, reading
 * nothing below it first, would never end, and is refused with a `TypeError` where it does.
 *
 * @throws {TypeError} where `make` is no function
 */
export function lazy<T>(make: () => Decoder<T>): Decoder<T> {
  if (typeof make !== "function") {
    throw new TypeError(`a lazy decoder is made with a function, not ${inWords(make)}`);
  }
  return new Lazy(make);
}

class Lazy<T> extends Decoder<T> {
  readonly #make: () => Decoder<T>;
  #made: Decoder<T> | undefined;
  #reads: Run<T> | undefined;
  /** What this decoder is reading now, one call within another, and how deep each is. */
  readonly #inputs: unknown[] = [];
  readonly #depths: number[] = [];

  constructor(make: () => Decoder<T>) {
    super();
    this.#make = make;
  }

  #target(): Decoder<T> {
    this.#made ??= this.#make();
    return this.#made;
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    const depth = depthOf(path);
    if (depth > DEPTH) {
      return failed(new Issue("invalid_format", { messageKey: INVALID_FORMAT_DEPTH, meta: { max: DEPTH }, path }));
    }
    // A call within another is as deep or deeper, so the calls at this depth are the last ones.
    for (let i = this.#depths.length - 1; i >= 0 && this.#depths[i] === depth; i -= 1) {
      if (Object.is(this.#inputs[i], input)) {
        throw new TypeError(`a lazy decoder reads the input at ${path.toString() || "the root"} within itself, which never ends`);
      }
    }
    this.#inputs.push(input);
    this.#depths.push(depth);
    this.#reads ??= readerOf(this.#target());
    try {
      return this.#reads(input, path);
    } finally {
      this.#inputs.pop();
      this.#depths.pop();
    }
  }

  metaValue(value: T): unknown {
    return this[metaWithin](value, newReading());
  }

  [metaWithin](value: T, reading: MetaReading): unknown {
    // As deep as decoding reads, and no deeper: below that the value is given as it is, and the
    // issue names it.
    if (reading.depth >= DEPTH) {
      return value;
    }
    reading.depth += 1;
    try {
      return saidWithin(this.#target(), value, reading);
    } finally {
      reading.depth -= 1;
    }
  }
}

/** A decoder giving `null` for a JSON null, and reading anything else, absence included, with `inner`. */
export function nullable<T>(inner: Decoder<T>): Decoder<T | null> {
  const reads = readerOf(inner);
  return new Around(inner as Decoder<NonNullable<T>>, (input, path) => (input === null ? ok(null) : reads(input, path)));
}

/** A decoder giving `fallback` for a JSON null or an absent value, and reading anything else with `inner`. */
export function withDefault<T>(inner: Decoder<T>, fallback: T): Decoder<T> {
  const reads = readerOf(inner);
  return new Around(inner as Decoder<NonNullable<T>>, (input, path) =>
    input === null || input === undefined ? ok(fallback) : reads(input, path),
  );
}

/** `inner`, giving `fallback` instead of any failure. */
export function recover<T>(inner: Decoder<T>, fallback: T): Decoder<T> {
  return recoverWith(inner, () => fallback);
}

/** `inner`, giving what `f` makes of the issues instead of any failure. */
export function recoverWith<T>(inner: Decoder<T>, f: (issues: Issues) => T): Decoder<T> {
  const reads = readerOf(inner);
  return new Around(inner as Decoder<NonNullable<T>>, (input, path) => {
    const read = reads(input, path);
    return read.issues === undefined ? read : ok(f(read.issues));
  });
}
