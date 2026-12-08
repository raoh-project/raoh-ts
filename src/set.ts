// A set of values compared as the value model compares them.

import { elements } from "./arguments.ts";
import { Comparison, includesSame, keyOf, same } from "./meta.ts";
import { madeHere, ofThisCopy, privately, tagged, token } from "./copy.ts";

/** Reads the members a `ValueSet` holds; the class hands it over in its static block. */
let membersIn: (set: ValueSet<unknown>) => readonly unknown[];

/**
 * A finite set whose members are told apart as the value model tells values apart: +0 and -0 are
 * two members, every NaN is one, and decimals, lists and other structured values are members by
 * what they hold, not by identity. A JavaScript `Set` compares by SameValueZero and identity, and
 * so holds neither.
 */
export class ValueSet<E> implements Iterable<E> {
  readonly #members: readonly E[];
  readonly #keys: ReadonlySet<string>;

  /** Takes what {@link of} made of the values, which nothing else holds. */
  private constructor(given: typeof token, members: readonly E[], keys: ReadonlySet<string>) {
    privately(given, "ValueSet", "ValueSet.of");
    this.#members = members;
    this.#keys = keys;
    madeHere(this, ValueSet);
  }

  /**
   * The set of the values given, each kept the first time it occurs. An array is read by index as
   * it holds its elements; any other iterable by its iterator, which is the caller's to give, read
   * to its end before any value is compared, as a comparison reads each value once.
   */
  static of<E>(values: Iterable<E>): ValueSet<E> {
    const given = (Array.isArray(values) ? elements(values, "the values") : [...values]) as readonly E[];
    const members: E[] = [];
    const keys = new Set<string>();
    const comparison = new Comparison();
    for (const value of given) {
      const key = keyOf(value);
      if (key !== undefined) {
        if (keys.has(key)) {
          continue;
        }
        keys.add(key);
      } else if (members.some((member) => comparison.same(member, value))) {
        continue;
      }
      members.push(value);
    }
    return new ValueSet(token, Object.freeze(members), keys);
  }

  static {
    tagged(this, "ValueSet");
    membersIn = (set) => set.#members;
  }

  get size(): number {
    return this.#members.length;
  }

  /** Whether `value` is a member. */
  has(value: E): boolean {
    const key = keyOf(value);
    return key !== undefined ? this.#keys.has(key) : includesSame(this.#members, value);
  }

  [Symbol.iterator](): Iterator<E> {
    return this.#members[Symbol.iterator]();
  }

  /** The members, in the order they were first given. */
  values(): readonly E[] {
    return this.#members;
  }

  /** Whether the two sets have the same members. */
  equals(other: unknown): boolean {
    return ofThisCopy(this, ValueSet, "ValueSet") && ofThisCopy(other, ValueSet, "ValueSet") && same(this, other);
  }

  toJSON(): readonly E[] {
    return this.#members;
  }
}

/** The members of `set`, in order, read by the class `ValueSet` itself. */
export function valueSetMembers(set: ValueSet<unknown>): readonly unknown[] {
  return membersIn(set);
}
