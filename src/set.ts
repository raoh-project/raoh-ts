// A set of values compared as the value model compares them.

import { elements } from "./arguments.ts";
import { type Sameness, keyOf, same, sameRun } from "./meta.ts";
import { madeHere, ofThisCopy, privately, tagged, token } from "./copy.ts";

/** Reads the members a `ValueSet` holds; the class hands it over in its static block. */
let membersIn: (set: ValueSet<unknown>) => readonly unknown[];
/** Reads the index of a `ValueSet`'s members; the class hands it over in its static block. */
let indexIn: (set: ValueSet<unknown>) => SameIndex<unknown>;

/**
 * Values told apart as the value model tells them apart, each class of values that are the same
 * numbered from 0 in the order its first value came. A value {@link keyOf} gives a key is found by
 * its key, in time that does not grow with how many values there are. A value it gives none, one
 * of structure or outside the model, can be the same only as another without a key, and is compared
 * with those alone, by the `same` it is asked with. Every set of values a decoder keeps or reads,
 * the values it allows, the elements it requires, the members of a set, is held in one, so that no
 * scalar is compared with every other.
 *
 * `same` is asked as `same(member, value)`: a value the index holds, then the value asked about.
 * It is given at each call, not kept, so that a comparison run that reads a decoder's input, and
 * keeps what it read, lasts no longer than the run.
 */
export class SameIndex<V> {
  /** The first value of each class, by its number. */
  readonly #firsts: V[] = [];
  readonly #byKey = new Map<string, number>();
  /** The numbers of the classes whose values have no key. */
  readonly #keyless: number[] = [];

  /** How many classes there are. */
  get size(): number {
    return this.#firsts.length;
  }

  /** The first value of each class, in the order the classes came. */
  values(): readonly V[] {
    return this.#firsts;
  }

  /** The number of the class `value` is in, or -1 where it is in none. */
  classOf(value: unknown, same: Sameness): number {
    const key = keyOf(value);
    if (key !== undefined) {
      return this.#byKey.get(key) ?? -1;
    }
    for (const i of this.#keyless) {
      if (same(this.#firsts[i], value)) {
        return i;
      }
    }
    return -1;
  }

  /**
   * The number of the class `value` is in, a new class numbered {@link size} where it is in none.
   * So a value is new exactly where the number is the size before it was added.
   */
  add(value: V, same: Sameness): number {
    const key = keyOf(value);
    const known = key !== undefined ? this.#byKey.get(key) ?? -1 : this.classOf(value, same);
    if (known >= 0) {
      return known;
    }
    const i = this.#firsts.length;
    if (key !== undefined) {
      this.#byKey.set(key, i);
    } else {
      this.#keyless.push(i);
    }
    this.#firsts.push(value);
    return i;
  }
}

/**
 * A finite set whose members are told apart as the value model tells values apart: +0 and -0 are
 * two members, every NaN is one, and decimals, lists and other structured values are members by
 * what they hold, not by identity. A JavaScript `Set` compares by SameValueZero and identity, and
 * so holds neither.
 */
export class ValueSet<E> implements Iterable<E> {
  readonly #members: readonly E[];
  readonly #index: SameIndex<E>;

  /** Takes what {@link of} made of the values, which nothing else holds. */
  private constructor(given: typeof token, index: SameIndex<E>) {
    privately(given, "ValueSet", "ValueSet.of");
    this.#members = Object.freeze([...index.values()]);
    this.#index = index;
    madeHere(this, ValueSet);
  }

  /**
   * The set of the values given, each kept the first time it occurs. An array is read by index as
   * it holds its elements; any other iterable by its iterator, which is the caller's to give, read
   * to its end before any value is compared, as a comparison reads each value once.
   */
  static of<E>(values: Iterable<E>): ValueSet<E> {
    const given = (Array.isArray(values) ? elements(values, "the values") : [...values]) as readonly E[];
    const index = new SameIndex<E>();
    const same = sameRun();
    for (const value of given) {
      index.add(value, same);
    }
    return new ValueSet(token, index);
  }

  static {
    tagged(this, "ValueSet");
    membersIn = (set) => set.#members;
    indexIn = (set) => set.#index;
  }

  get size(): number {
    return this.#members.length;
  }

  /** Whether `value` is a member. */
  has(value: E): boolean {
    return this.#index.classOf(value, sameRun()) >= 0;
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

/** The index of the members of `set`, read by the class `ValueSet` itself. */
export function valueSetIndex(set: ValueSet<unknown>): SameIndex<unknown> {
  return indexIn(set);
}
