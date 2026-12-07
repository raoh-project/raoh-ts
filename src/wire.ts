// How issues and the values of the value model are written as JSON.
//
// There is one way, and it is the Raoh Specification's observation of a value
// (spec/observation.md): an integer is a JSON number of all its digits, a float its canonical
// decimal or, where JSON cannot carry it, a tag ({"float": "-0"}, {"float": "NaN"},
// {"float": "+Infinity"}, {"float": "-Infinity"}), a decimal the text of its coefficient and
// scale, a list an array, a record an object, and the issues of a one_of_failed an array of
// issues. Every number is held as a JsonNumber of the text to write, so none is rounded on the
// way out.

import type { Decimal } from "./decimal.ts";
import { elementAt, entriesOf, nameOf, ownProperties } from "./data.ts";
import { type Float, floatJson } from "./float.ts";
import { JsonNumber } from "./input.ts";
import type { Issue, Issues } from "./issue.ts";
import { type MessageResolver, Messages } from "./messages.ts";
import { messageForm } from "./meta.ts";
import { lexemeText, metaKindOf, setMembers } from "./metadata.ts";
import type { Temporal } from "./temporal.ts";

/** A JSON value as this library writes one: every number a JsonNumber of its exact text. */
export type Wire = null | boolean | string | JsonNumber | readonly Wire[] | { readonly [member: string]: Wire };

/**
 * An issue held in another's metadata, the candidates of a `one_of_failed`, as the
 * specification observes the `issues` type: a path, a code, a message and metadata, and no
 * message key.
 */
export interface NestedIssueWire {
  readonly path: string;
  readonly code: string;
  readonly message: string;
  readonly meta: { readonly [name: string]: Wire };
}

/** An issue as JSON: a nested issue's parts, and its message key. */
export interface IssueWire extends NestedIssueWire {
  readonly messageKey: string;
}

/**
 * `issue` as JSON: its path as a JSON Pointer, its code, its message key, its sentence as
 * `resolver` writes it (or as it was given), and its metadata, each value as its observation.
 */
export function issueWire(issue: Issue, resolver: MessageResolver = Messages.english): IssueWire {
  const { path, code, message, meta } = nestedIssueWire(issue, resolver);
  return { path, code, messageKey: issue.messageKey, message, meta };
}

/** `issue` as JSON where it is held in another issue's metadata: everything but its message key. */
export function nestedIssueWire(issue: Issue, resolver: MessageResolver = Messages.english): NestedIssueWire {
  return {
    path: issue.path.toString(),
    code: issue.code,
    message: issue.message(resolver),
    meta: named(ownProperties(issue.meta), resolver),
  };
}

/**
 * A metadata value as its observation. A JavaScript number is an int32 where it is an integer
 * and a float64 otherwise; a temporal value is its text; a set is an array; and a map is an
 * object, each key named by its message form. Only what an issue's metadata holds is written
 * (metadata.ts), as an issue admitted it: no copy of one holds itself, and none runs code of the
 * program's to be written.
 *
 * @throws {TypeError} for a value no metadata holds
 */
export function wire(value: unknown, resolver: MessageResolver = Messages.english): Wire {
  switch (metaKindOf(value)) {
    case undefined:
      throw new TypeError(`a ${nameOf(value)} is no value an issue's metadata holds, and has no JSON`);
    case "absent":
    case "null":
      return null;
    case "boolean":
    case "string":
      return value as boolean | string;
    case "bigint":
      return new JsonNumber((value as bigint).toString());
    case "number": {
      const n = value as number;
      return Number.isInteger(n) && !Object.is(n, -0) ? new JsonNumber(String(n)) : floatJson(n, 64);
    }
    case "float":
      return floatJson((value as Float).value, (value as Float).width);
    case "decimal":
    case "temporal":
      return (value as Decimal | Temporal).toString();
    case "lexeme":
      return new JsonNumber(lexemeText(value as object));
    case "issues":
      return (value as Issues).list.map((issue) => nestedIssueWire(issue, resolver) as unknown as Wire);
    case "list": {
      const list = value as readonly unknown[];
      return Array.from({ length: list.length }, (_, i) => wire(elementAt(list, i), resolver));
    }
    case "set":
      return setMembers(value as object).map((member) => wire(member, resolver));
    case "map":
      return named(entriesOf(value as ReadonlyMap<unknown, unknown>)
        .map(([key, each]) => [typeof key === "string" ? key : messageForm(key), each]), resolver);
    case "record":
      return named(ownProperties(value as object), resolver);
  }
}

function named(members: readonly (readonly [string, unknown])[], resolver: MessageResolver): { [name: string]: Wire } {
  const out: { [name: string]: Wire } = {};
  for (const [name, value] of members) {
    Object.defineProperty(out, name, {
      value: wire(value, resolver),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}
