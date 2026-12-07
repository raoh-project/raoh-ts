// What a decoder that fails gives, and what decoding comes to.

import { type MessageResolver, Messages } from "./messages.ts";
import { Path } from "./path.ts";
import { type IssueWire, issueWire } from "./wire.ts";
import { ofThisCopy, tagOf } from "./copy.ts";

/** What an issue is made with, besides its code. */
export interface IssueInit {
  /** The kind of problem within the code's class; the code itself when not given. */
  readonly messageKey?: string;
  /** Named values that describe the problem. */
  readonly meta?: Readonly<Record<string, unknown>>;
  /** A sentence of the issue's own, which every catalogue leaves as it is. */
  readonly message?: string;
  /** Where the problem is, relative to where the issue is given. */
  readonly path?: Path | readonly (string | number)[];
}

/**
 * One thing the input did wrong: where it is, its code, the message key that says which kind of
 * problem within the code it is, and the metadata that describes it.
 *
 * An issue carries no sentence unless whoever made it gave one. {@link message} writes one from a
 * catalogue, the English one unless another is given, so the same issue reads in each person's
 * language.
 */
export class Issue {
  readonly path: Path;
  readonly code: string;
  readonly messageKey: string;
  readonly meta: Readonly<Record<string, unknown>>;
  /** The sentence the issue was given, if it was given one. */
  readonly givenMessage: string | undefined;

  constructor(code: string, init: IssueInit = {}) {
    for (const [name, text] of [["code", code], ["messageKey", init.messageKey ?? code], ["message", init.message ?? ""]]) {
      if (typeof text !== "string") {
        throw new TypeError(`an issue's ${name} is a string, not ${String(text)}`);
      }
    }
    this.code = code;
    this.messageKey = init.messageKey ?? code;
    this.meta = frozen({ ...init.meta }) as Readonly<Record<string, unknown>>;
    this.givenMessage = init.message;
    this.path = init.path === undefined
      ? Path.ROOT
      : ofThisCopy(init.path, Path, "Path")
        ? init.path
        : Path.of(...(init.path as readonly (string | number)[]));
    // What an issue says is fixed when it is made: readonly holds only in TypeScript.
    Object.freeze(this);
  }

  get [Symbol.toStringTag](): string {
    return tagOf("Issue");
  }

  /** The sentence for the issue: the one it was given, or the one `resolver` writes. */
  message(resolver: MessageResolver = Messages.english): string {
    return this.givenMessage ?? resolver.resolve(this);
  }

  /** The same issue with `message` as its sentence. */
  withMessage(message: string): Issue {
    return this.#with({ message });
  }

  /** The same issue, its path read as starting at `base`. */
  under(base: Path): Issue {
    return base.isRoot ? this : this.#with({ path: base.concat(this.path) });
  }

  #with(changes: Partial<IssueInit>): Issue {
    return new Issue(this.code, {
      messageKey: this.messageKey,
      meta: this.meta,
      message: this.givenMessage,
      path: this.path,
      ...changes,
    });
  }

  /**
   * The issue as JSON, with its English sentence; {@link issueWire} writes it with another
   * catalogue's. It takes no argument: `JSON.stringify` hands `toJSON` the member name.
   */
  toJSON(): IssueWire {
    return issueWire(this);
  }
}

/** The issues a failed decode gives, in the order they were found; never empty. */
export class Issues implements Iterable<Issue> {
  readonly #list: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    if (issues.length === 0) {
      throw new RangeError("a failure has at least one issue");
    }
    for (const issue of issues) {
      if (!ofThisCopy(issue, Issue, "Issue")) {
        throw new TypeError(`${String(issue)} is not an issue`);
      }
    }
    this.#list = Object.freeze([...issues]);
  }

  get [Symbol.toStringTag](): string {
    return tagOf("Issues");
  }

  get length(): number {
    return this.#list.length;
  }

  /** The issues, in order. */
  get list(): readonly Issue[] {
    return this.#list;
  }

  [Symbol.iterator](): Iterator<Issue> {
    return this.#list[Symbol.iterator]();
  }

  /** The same issues, their paths read as starting at `base`. */
  under(base: Path): Issues {
    return base.isRoot ? this : new Issues(this.#list.map((issue) => issue.under(base)));
  }

  /**
   * The issues at `path`, in order, and none where nothing was found there: what a form shows beside
   * the field the path names. The path is a `Path` or its segments, a number naming an element by
   * its index, so `at(["lines", 0, "sku"])` is the issues of the first line's `sku`. An issue at a
   * path below or above it is not at it.
   */
  at(path: Path | readonly (string | number)[]): readonly Issue[] {
    const wanted = ofThisCopy(path, Path, "Path") ? path : Path.of(...(path as readonly (string | number)[]));
    return this.#list.filter((issue) => issue.path.equals(wanted));
  }

  /** The sentences for the issues, grouped by the JSON Pointer of their path. */
  flatten(resolver: MessageResolver = Messages.english): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const issue of this.#list) {
      const path = issue.path.toString();
      (out[path] ??= []).push(issue.message(resolver));
    }
    return out;
  }

  /** The issues as JSON, in order, their sentences written by `resolver`. */
  toWire(resolver: MessageResolver = Messages.english): IssueWire[] {
    return this.#list.map((issue) => issueWire(issue, resolver));
  }

  /** The issues as JSON, in order, with their English sentences. */
  toJSON(): IssueWire[] {
    return this.toWire();
  }
}

/** What decoding came to when it succeeded. */
export interface Ok<T> {
  readonly value: T;
  readonly issues?: undefined;
}

/** What decoding came to when it failed. */
export interface Failed {
  readonly issues: Issues;
  readonly value?: undefined;
}

/** What decoding comes to: the value, or the issues that kept it from being one. */
export type Result<T> = Ok<T> | Failed;

/** A success holding `value`. */
export function ok<T>(value: T): Ok<T> {
  return { value };
}

/** A failure with the issues given. */
export function failed(issues: Issues | Issue | readonly Issue[]): Failed {
  if (ofThisCopy(issues, Issues, "Issues")) {
    return { issues };
  }
  return { issues: new Issues(ofThisCopy(issues, Issue, "Issue") ? [issues] : (issues as readonly Issue[])) };
}

/**
 * `value` with every array and plain object in it copied and frozen: what an issue's metadata holds
 * is fixed with the issue, and what the caller handed over is left as it was. A value of a class is
 * kept as it is, as it keeps itself. An array or a plain object that holds itself is refused with a
 * TypeError: no copy of it is finite, and no message or JSON writes it.
 */
function frozen(value: unknown, holders: readonly object[] = []): unknown {
  const isPlain = typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
  if (!Array.isArray(value) && !isPlain) {
    return value;
  }
  const held = value as object;
  if (holders.includes(held)) {
    throw new TypeError("an issue's metadata holds itself");
  }
  const inner = [...holders, held];
  if (Array.isArray(held)) {
    return Object.freeze(held.map((each) => frozen(each, inner)));
  }
  return Object.freeze(Object.fromEntries(Object.entries(held).map(([name, each]) => [name, frozen(each, inner)])));
}
