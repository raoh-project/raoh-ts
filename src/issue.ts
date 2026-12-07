// What a decoder that fails gives, and what decoding comes to.

import { type MessageResolver, Messages, resolverOf } from "./messages.ts";
import { Path, heldPath, pathArgument } from "./path.ts";
import { type IssueWire, issueWire } from "./wire.ts";
import { isExactly, isMadeAs, madeHere, ofThisCopy, tagged } from "./copy.ts";
import { elements, option, text } from "./arguments.ts";
import { inWords, ownProperty } from "./data.ts";
import { admitted } from "./metadata.ts";

/** What an issue is made with, besides its code. */
export interface IssueInit {
  /** The kind of problem within the code's class; the code itself when not given. */
  readonly messageKey?: string;
  /**
   * Named values that describe the problem: values of the value model, and lists, sets, maps and
   * records of them, which the issue holds a fixed copy of. Anything else, a value that holds
   * itself, and a property that is a getter are refused with a TypeError.
   */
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
    this.code = text(code, "an issue's code");
    const messageKey = option(init, "messageKey", "an issue's init");
    const meta = option(init, "meta", "an issue's init");
    const message = option(init, "message", "an issue's init");
    const path = option(init, "path", "an issue's init");
    this.messageKey = text(messageKey ?? code, "an issue's message key");
    this.meta = admitted((meta ?? {}) as Readonly<Record<string, unknown>>);
    this.givenMessage = message === undefined ? undefined : text(message, "an issue's message");
    this.path = path === undefined ? Path.ROOT : heldPath(path);
    // What an issue says is fixed when it is made: readonly holds only in TypeScript.
    madeHere(this, Issue);
  }

  static {
    tagged(this, "Issue");
  }

  /** The sentence for the issue: the one it was given, or the one `resolver` writes. */
  message(resolver: MessageResolver = Messages.english): string {
    return this.givenMessage ?? resolverOf(resolver)(this);
  }

  /** The same issue with `message` as its sentence. */
  withMessage(message: string): Issue {
    return this.#with({ message });
  }

  /** The same issue, its path read as starting at `base`. */
  under(base: Path): Issue {
    pathArgument(base);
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

/** Reads the issues an `Issues` holds; the class hands it over in its static block. */
let issuesIn: (issues: Issues) => readonly Issue[];

/** The issues a failed decode gives, in the order they were found; never empty. */
export class Issues implements Iterable<Issue> {
  readonly #list: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    const given = elements(issues, "the issues");
    if (given.length === 0) {
      throw new RangeError("a failure has at least one issue");
    }
    for (const issue of given) {
      if (!ofThisCopy(issue, Issue, "Issue") || !isMadeAs(issue, Issue)) {
        throw new TypeError(`${inWords(issue)} is not an issue`);
      }
    }
    this.#list = Object.freeze(given as Issue[]);
    madeHere(this, Issues);
  }

  static {
    tagged(this, "Issues");
    issuesIn = (issues) => issues.#list;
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
    pathArgument(base);
    return base.isRoot ? this : new Issues(this.#list.map((issue) => issue.under(base)));
  }

  /**
   * The issues at `path`, in order, and none where nothing was found there: what a form shows beside
   * the field the path names. The path is a `Path` or its segments, a number naming an element by
   * its index, so `at(["lines", 0, "sku"])` is the issues of the first line's `sku`. An issue at a
   * path below or above it is not at it.
   */
  at(path: Path | readonly (string | number)[]): readonly Issue[] {
    const wanted = heldPath(path);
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

/**
 * `issues` as an issue's metadata holds them: issues of the class `Issue` itself, each the same
 * as the one given. What an issue of a class that extends `Issue` says is read from the fields
 * `Issue` set and froze, so that a message or the JSON of the issue holding them runs none of
 * that class's methods.
 */
export function heldIssues(issues: Issues): Issues {
  const list = issuesIn(issues);
  if (isExactly(issues, Issues) && list.every((issue) => isExactly(issue, Issue))) {
    return issues;
  }
  return new Issues(list.map((issue) => (isExactly(issue, Issue) ? issue : sameIssue(issue))));
}

/** An issue of the class `Issue` saying what `issue` says, read from the fields `Issue` set. */
function sameIssue(issue: Issue): Issue {
  const read = (name: string): unknown => ownProperty(issue, name);
  return new Issue(read("code") as string, {
    messageKey: read("messageKey") as string,
    meta: read("meta") as Readonly<Record<string, unknown>>,
    message: read("givenMessage") as string | undefined,
    path: read("path") as Path,
  });
}

/** The issues `issues` holds, in order, read by the class `Issues` itself. */
export function issuesOf(issues: Issues): readonly Issue[] {
  return issuesIn(issues);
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
