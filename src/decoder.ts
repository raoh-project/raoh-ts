// A value that describes how to read an input, and the ways decoders compose.

import { func, message as givenMessage, string, withMethods } from "./arguments.ts";
import { boundTo, callFunction, hasHole, inWords, inheritedProperty } from "./data.ts";
import { ofThisCopy } from "./copy.ts";
import { DEPTH, parse } from "./input.ts";
import { Issue, Issues, type Result, failed, ok } from "./issue.ts";
import { INVALID_FORMAT_DEPTH, INVALID_FORMAT_JSON } from "./messages.ts";
import { described } from "./metadata.ts";
import { Path, depthOf, isBelow, pathArgument, pathText } from "./path.ts";

/** How a decoder reads an input at a path. */
export type Run<T> = (input: unknown, path: Path) => Result<T>;

/** Reads how a decoder this library made reads; each class hands it over in its static block. */
let runOfChain: <T>(chain: Chain<T>) => Run<T>;
let runOfAround: <T>(around: Around<T>) => Run<T>;

/**
 * `value`, a decoder given to the library: an object with the methods `decodeAt` and `metaValue`,
 * of this library's classes, one extending them, or another copy's.
 *
 * @throws {TypeError} where it is none
 */
export function decoderOf<T>(value: unknown, what: string): Decoder<T> {
  return withMethods(value, what, "decodeAt", "metaValue");
}

/**
 * How `decoder` reads, as a decoder that holds it calls it; `decoder` is read as {@link decoderOf}
 * reads it. Where this library made `decoder` and its class reads as the library's does, that is
 * how it reads, called with no call of `decodeAt` in between, so that each decoder a level of the
 * input passes through costs the stack one call; a decoder of any other class is called through
 * its `decodeAt`.
 */
export function readerOf<T>(decoder: Decoder<T>, what = "a decoder"): Run<T> {
  const decodeAt = inheritedProperty(decoderOf(decoder, what), "decodeAt") as Decoder<T>["decodeAt"];
  if (decoder instanceof Chain && decodeAt === Chain.prototype.decodeAt) {
    return runOfChain(decoder);
  }
  if (decoder instanceof Around && decodeAt === Around.prototype.decodeAt) {
    return runOfAround(decoder);
  }
  return boundTo(decodeAt, decoder);
}

/**
 * What a decoder made of a list, a map or a tuple it said: `said`, and `below`, how many lazy
 * decoders deep under it the saying went. Made where no lazy decoder stopped, it holds wherever the
 * holder is no deeper than the bound less `below`, since nothing in it depends on its depth.
 */
interface Said {
  readonly said: unknown;
  readonly below: number;
}

/**
 * The saying under way: one {@link Decoder.metaValue} called from outside any other, and every
 * `metaValue` it reaches, through whatever classes and overrides, `super` included. It is held here
 * and not handed from call to call, since a `metaValue` of the program's passes nothing on, and one
 * saying is what lets a value held in many places be said once and a lazy decoder know how deep it
 * is.
 */
export interface MetaReading {
  /** What each decoder said of each holder where no lazy decoder stopped. */
  readonly said: Map<object, Map<object, Said>>;
  /** What each decoder said of each holder where one did, by the depth it was said at. */
  readonly stopped: Map<object, Map<object, Map<number, unknown>>>;
  /** Whether each list read has a hole, asked once however many places hold it. */
  readonly holes: Map<object, boolean>;
  /**
   * How many calls of the program's code the saying is within now. What a saying asked for within
   * one gives is the program's, to change as it likes, so it is said anew and kept nowhere.
   */
  program: number;
  /** How many lazy decoders the saying is within now. */
  depth: number;
  /** The deepest the saying went, past the bound where a lazy decoder stopped. */
  reached: number;
}

let reading: MetaReading | undefined;

/**
 * The saying under way, and whether this call began it, in which case the caller ends it with
 * {@link endSaying} when it is done, thrown out of included. A `metaValue` within a lazy decoder
 * is called once a level, so it begins and ends a saying without a function of its own between it
 * and the next level's.
 */
export function beginSaying(): { readonly now: MetaReading; readonly began: boolean } {
  if (reading !== undefined) {
    return { now: reading, began: false };
  }
  reading = { said: new Map(), stopped: new Map(), holes: new Map(), program: 0, depth: 0, reached: 0 };
  return { now: reading, began: true };
}

/** Ends the saying {@link beginSaying} began. */
export function endSaying(): void {
  reading = undefined;
}

/**
 * What `say` gives within the saying under way, or within a new one that ends when `say` does, where
 * none is: so values said one after another, as an issue lists them, are one saying.
 */
export function inOneSaying<R>(say: () => R): R {
  const { began } = beginSaying();
  try {
    return say();
  } finally {
    if (began) {
      endSaying();
    }
  }
}

/** The `metaValue` of each class of this library that calls the program's code only as {@link asTheProgram} does. */
const LIBRARY_SAYINGS = new WeakSet<object>();

/** Records `say` as a `metaValue` of this library's, which calls the program's code only as {@link asTheProgram} does. */
export function sayingOfTheLibrary(say: (value: never) => unknown): void {
  LIBRARY_SAYINGS.add(say);
}

/**
 * `say` called with `value` on `self` as the program's code, which may keep and change what it is
 * given: every saying asked for within it, a `super.metaValue` included, gives a value said anew,
 * which nothing of the library's holds.
 */
export function asTheProgram(say: (value: never) => unknown, self: unknown, value: unknown): unknown {
  const now = reading;
  if (now === undefined) {
    return callFunction(say, self, value);
  }
  now.program += 1;
  try {
    return callFunction(say, self, value);
  } finally {
    now.program -= 1;
  }
}

/**
 * How `sayer`, a decoder or a field, says a value, as a decoder that holds it calls it: its
 * `metaValue`, read once here as {@link decoderOf} reads it. One of this library's is called as it
 * is; one of the program's, as {@link asTheProgram} calls it.
 *
 * @throws {TypeError} where `sayer` has no `metaValue`, or a getter in its place
 */
export function sayerOf(sayer: unknown, what: string): (value: unknown) => unknown {
  const say = inheritedProperty(withMethods(sayer, what, "metaValue"), "metaValue") as (value: unknown) => unknown;
  const says = boundTo(say, sayer);
  if (LIBRARY_SAYINGS.has(say)) {
    return says;
  }
  // As asTheProgram calls it, written out here: a decoder that holds itself calls this once a
  // level, and a call of asTheProgram's in between would cost the stack another.
  return (value) => {
    const now = reading;
    if (now === undefined) {
      return says(value);
    }
    now.program += 1;
    try {
      return says(value);
    } finally {
      now.program -= 1;
    }
  };
}

/**
 * What `decoder` says of `holder`, a list, a map or the values of an object's fields, within the
 * saying under way, or a new one where none is: what it said of it before, where that holds at the
 * depth the saying is at, and otherwise what `say` makes of it, kept for each place `holder` is held
 * again. Every decoder whose values hold others says them through this, so that whatever holds a
 * part many times says it once, and how deep a lazy decoder below it stopped is recorded whatever
 * holds it.
 *
 * Within the program's code, nothing is kept or given again: what is said there is the program's.
 * So a throw out of `say` that something catches within the saying is caught by the program's code,
 * and every saying it passes on the way is one within that code, which keeps nothing.
 */
export function sayHolder<D extends object, H extends object>(
  decoder: D,
  holder: H,
  say: (this: D, holder: H) => unknown,
): unknown {
  const { now, began } = beginSaying();
  if (now.program > 0) {
    // The program's code runs within a saying under way, so this call began none to end.
    return callFunction(say, decoder, holder);
  }
  try {
    const before = saidBefore(now, decoder, holder);
    if (before !== undefined) {
      return before.said;
    }
    const outer = startSaid(now);
    const said = callFunction(say, decoder, holder);
    const reached = now.reached;
    now.reached = Math.max(outer, reached);
    keep(now, decoder, holder, said, reached);
    return said;
  } finally {
    if (began) {
      endSaying();
    }
  }
}

/**
 * Whether `list` has a hole, asked once within the saying under way however many places hold it.
 * Within the program's code, which may change a list of its own between two sayings, it is asked
 * anew each time and kept nowhere, as what is said there is.
 */
export function holeIn(list: readonly unknown[]): boolean {
  const now = reading;
  if (now === undefined || now.program > 0) {
    return hasHole(list);
  }
  let hole = now.holes.get(list);
  if (hole === undefined) {
    hole = hasHole(list);
    now.holes.set(list, hole);
  }
  return hole;
}

/** What `decoder` says of `list` in `now` at its depth, if it has said it. */
function saidBefore(now: MetaReading, decoder: object, list: object): { readonly said: unknown } | undefined {
  const kept = now.said.get(list)?.get(decoder);
  if (kept !== undefined && now.depth + kept.below <= DEPTH) {
    now.reached = Math.max(now.reached, now.depth + kept.below);
    return kept;
  }
  const stopped = now.stopped.get(list)?.get(decoder);
  if (stopped?.has(now.depth) === true) {
    now.reached = DEPTH + 1;
    return { said: stopped.get(now.depth) };
  }
  return undefined;
}

/**
 * Begins saying a holder in `now`, giving how deep the saying had gone, so that what is kept is said
 * once for every depth at which a lazy decoder below stops, and once for all the others.
 */
function startSaid(now: MetaReading): number {
  const outer = now.reached;
  now.reached = now.depth;
  return outer;
}

/** Keeps what `decoder` said of `list`, a holder, in `now`, for each place it is held again. */
function keep(now: MetaReading, decoder: object, list: object, said: unknown, reached: number): void {
  if (reached <= DEPTH) {
    let byDecoder = now.said.get(list);
    if (byDecoder === undefined) {
      byDecoder = new Map();
      now.said.set(list, byDecoder);
    }
    byDecoder.set(decoder, { said, below: reached - now.depth });
    return;
  }
  let byDecoder = now.stopped.get(list);
  if (byDecoder === undefined) {
    byDecoder = new Map();
    now.stopped.set(list, byDecoder);
  }
  let byDepth = byDecoder.get(decoder);
  if (byDepth === undefined) {
    byDepth = new Map();
    byDecoder.set(decoder, byDepth);
  }
  byDepth.set(now.depth, said);
}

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
    func(f, "map's argument");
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
    func(f, "flatMap's argument");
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
    func(predicate, "refine's predicate");
    if (typeof issue !== "function" && !ofThisCopy(issue, Issue, "Issue")) {
      throw new TypeError(`refine's issue is an Issue or a function, not ${inWords(issue)}`);
    }
    // The value it gives is the one this decoder gave, and is said as this decoder says it.
    const refined = this.flatMap((value) => (predicate(value) ? ok(value) : failed(typeof issue === "function" ? issue(value) : issue)));
    return new Around(this as Decoder<NonNullable<T>>, readerOf(refined));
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
    this.#run = func(run, "a decoder's run");
  }

  static {
    runOfChain = (chain) => chain.#run;
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    pathArgument(path);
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
    func(f, "a check's test");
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
export class Around<T> extends Decoder<T> {
  readonly #run: Run<T>;
  readonly #says: (value: unknown) => unknown;

  constructor(inner: Decoder<NonNullable<T>>, run: Run<T>) {
    super();
    this.#says = sayerOf(inner, "a decoder");
    this.#run = run;
  }

  static {
    runOfAround = (around) => around.#run;
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    pathArgument(path);
    return this.#run(input, path);
  }

  metaValue(value: T): unknown {
    return value === null || value === undefined ? value : this.#says(value);
  }
}

/**
 * A decoder that reads with the decoder `make` gives, which it asks for the first time it is used:
 * a decoder that holds itself, for an input that nests without a fixed depth.
 *
 * A decoder that holds itself reads the input one call within another, so how deep it reads is
 * bounded, as `parse` bounds the text it reads: a value it reaches more than 1000 levels down gives
 * `invalid_format` there, under the message key `invalid_format.depth`. What the bound holds is the
 * depth of the input, not the stack: how many calls a level costs depends on the decoders that
 * read it, and the decoders of this library leave room on Node's default stack for what was
 * measured of them, not for any decoder a program composes. A lazy decoder that reads the same
 * input at the same path within itself, reading nothing below it first, would never end, and is
 * refused with a `TypeError` where it does.
 *
 * Where `make` throws, so does the use that asked for its decoder, and the next use asks again.
 * Where `make` uses the decoder it is making, it is refused with a `TypeError`.
 *
 * @throws {TypeError} where `make` is no function
 */
export function lazy<T>(make: () => Decoder<T>): Decoder<T> {
  return new Lazy(func(make, "lazy's argument"));
}

/**
 * The input, the path and the depth of the lazy decoder innermost in the decoding under way, if one
 * is reading. They are held here and not handed from call to call, since a decoder of the program's
 * may read a part with `decode`, which starts a path of its own at the root, and the depth a lazy
 * decoder is bounded by is how deep the part is in what is being decoded, counted through every
 * such call.
 */
let lazyInput: unknown;
let lazyPath: Path | undefined;
let lazyDepth = 0;

/**
 * How deep `input` at `path` is in what is being decoded. Below the path of the innermost lazy
 * decoder, it is as many levels deeper as it is below that path; at that path, as deep where
 * it is the same input, as the decoders of a level read it, and a level deeper where it is another,
 * as a decode begun within reads a part from the root. At a path not below it, a decode was begun
 * within: a level deeper, and as deep again as `path`.
 */
function depthWithin(outerInput: unknown, outerPath: Path | undefined, outerDepth: number, input: unknown, path: Path): number {
  if (outerPath === undefined) {
    return depthOf(path);
  }
  const steps = depthOf(path) - depthOf(outerPath);
  if (steps >= 0 && isBelow(path, outerPath, steps)) {
    return steps > 0 || Object.is(input, outerInput) ? outerDepth + steps : outerDepth + 1;
  }
  return outerDepth + 1 + depthOf(path);
}

/** How the decoder a lazy decoder's function gave reads and says values, each read once. */
interface Made<T> {
  readonly reads: Run<T>;
  readonly says: (value: unknown) => unknown;
}

class Lazy<T> extends Decoder<T> {
  readonly #make: () => Decoder<T>;
  #made: Made<T> | undefined;
  /** Whether `make` is being asked now, which a use of this decoder within it would ask again. */
  #making = false;
  /** What this decoder is reading now, one call within another, and how deep each is. */
  readonly #inputs: unknown[] = [];
  readonly #depths: number[] = [];

  constructor(make: () => Decoder<T>) {
    super();
    this.#make = make;
  }

  /**
   * The decoder `make` gives, asked for the first time it gives one: a throw from `make` keeps
   * nothing, so the next use asks again.
   */
  #target(): Made<T> {
    if (this.#made !== undefined) {
      return this.#made;
    }
    if (this.#making) {
      throw new TypeError("the function of a lazy decoder uses the decoder it is making");
    }
    this.#making = true;
    try {
      const made = decoderOf<T>(asTheProgram(this.#make, undefined, undefined), "what the function of a lazy decoder gives");
      this.#made = { reads: readerOf(made), says: sayerOf(made, "what the function of a lazy decoder gives") };
      return this.#made;
    } finally {
      this.#making = false;
    }
  }

  decodeAt(input: unknown, path: Path): Result<T> {
    pathArgument(path);
    const outerInput = lazyInput;
    const outerPath = lazyPath;
    const outerDepth = lazyDepth;
    const depth = depthWithin(outerInput, outerPath, outerDepth, input, path);
    if (depth > DEPTH) {
      return failed(new Issue("invalid_format", { messageKey: INVALID_FORMAT_DEPTH, meta: { max: DEPTH }, path }));
    }
    // A call within another is as deep or deeper, so the calls at this depth are the last ones. Each
    // is at a path equal to this one: `depthWithin` counts a call as deep as the one it is within
    // only at a path equal to that one's, and with its input.
    for (let i = this.#depths.length - 1; i >= 0 && this.#depths[i] === depth; i -= 1) {
      if (Object.is(this.#inputs[i], input)) {
        throw new TypeError(`a lazy decoder reads the input at ${path.isRoot ? "the root" : pathText(path)} within itself, which never ends`);
      }
    }
    // Asked before anything of the reading is recorded, so that a throw from `make` leaves none.
    const { reads } = this.#target();
    this.#inputs.push(input);
    this.#depths.push(depth);
    lazyInput = input;
    lazyPath = path;
    lazyDepth = depth;
    try {
      return reads(input, path);
    } finally {
      lazyInput = outerInput;
      lazyPath = outerPath;
      lazyDepth = outerDepth;
      this.#inputs.pop();
      this.#depths.pop();
    }
  }

  /**
   * What the decoder `make` gave says of `value`, as deep as decoding reads and no deeper: below
   * that the value is given as it is, and the issue names it.
   */
  metaValue(value: T): unknown {
    const { now, began } = beginSaying();
    if (now.depth >= DEPTH) {
      now.reached = DEPTH + 1;
      if (began) {
        endSaying();
      }
      return value;
    }
    now.depth += 1;
    now.reached = Math.max(now.reached, now.depth);
    try {
      return this.#target().says(value);
    } finally {
      now.depth -= 1;
      if (began) {
        endSaying();
      }
    }
  }
}

sayingOfTheLibrary(Decoder.prototype.metaValue);
sayingOfTheLibrary(Around.prototype.metaValue);
sayingOfTheLibrary(Lazy.prototype.metaValue);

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
  func(f, "recoverWith's argument");
  const reads = readerOf(inner);
  return new Around(inner as Decoder<NonNullable<T>>, (input, path) => {
    const read = reads(input, path);
    return read.issues === undefined ? read : ok(f(read.issues));
  });
}
