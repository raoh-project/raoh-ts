// Telling a value this copy of the library made from any other object.
//
// A value of one of this library's classes is read through the library's own code: a decimal by
// its coefficient and scale, a set by its members. That holds only of a value the class's
// constructor made, and of no object that merely looks like one: `Object.create(Decimal.prototype)`
// has the prototype of a decimal and none of what its constructor checks. So each constructor
// records what it made, in a set no one else can add to, and an object is one of the library's
// values only where it is recorded there. Each such value is frozen once made, so nothing can be
// put on it afterwards in place of what its class says.
//
// What is out of reach is a change to this library's classes themselves, or to JavaScript's own,
// such as a method of `Decimal.prototype` or `Map.prototype` replaced: the library relies on its
// classes and the language's being as they were defined.
//
// A program can come to hold two copies of @raoh/core: a library built on Raoh that brings its own,
// and the application's. A value one copy made is then not recorded by the other, and a check by
// `instanceof` would read it as some other value without a word: a JsonNumber written as an
// object, a Path walked as if it were a list. Every class here carries its name as its
// `Symbol.toStringTag`, which a copy shares with every other, so where a value is taken as an
// input or an argument, one of the same class from another copy is refused as the mistake in how
// the program was installed that it is. One copy is what a peer dependency on @raoh/core gives a
// library and its application. Where a value is only described, in a message or an issue, one of
// another copy is named by its class, as any value outside the model is.
//
// The tag is a property that holds its text, read as it is held: a tag a getter computes is code,
// which reading a value never runs (data.ts). A copy whose classes compute their tag is not told
// apart, and its values are read as the objects of another class they then are.

import { toStringTagOf } from "./data.ts";

const PREFIX = "@raoh/core ";

/**
 * Every value one of this copy's constructors made, with the class whose constructor that was. The
 * prototype of a value says nothing of that: `Reflect.construct(Decimal, args, Issues)` runs the
 * constructor of a decimal and gives what it made the prototype of `Issues`.
 */
const made = new WeakMap<object, Function>();

/**
 * Records `value` as made by the constructor of `owner`, its own class named in it and not taken
 * from `new.target`, which the caller chooses; and freezes it. Each constructor calls this last,
 * once every field is set and every invariant of its class holds: a record here says that they
 * hold, not merely that a constructor ran. So a constructor that takes what only this library may
 * hand it, such as the parts of a value already checked, is private to the library in JavaScript
 * too, by a token no one else holds (see `token`).
 */
export function madeHere<T extends object>(value: T, owner: Function): T {
  made.set(value, owner);
  return Object.freeze(value);
}

/**
 * The class of this copy's whose constructor made `value`, where `value` is an instance of it, of a
 * class extending it included; `undefined` where none did. It never throws.
 */
export function madeBy(value: unknown): Function | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const owner = made.get(value);
  return owner !== undefined && value instanceof owner ? owner : undefined;
}

/**
 * What a constructor that is private to this library asks to be handed. TypeScript's `private`
 * holds only in TypeScript, and `Reflect.construct` calls any constructor; one that checks for this
 * token is called by this library's code alone, which hands it only what it has checked.
 */
export const token: unique symbol = Symbol("made by @raoh/core");

/** Refuses a call of a constructor private to this library from anywhere else. */
export function privately(given: unknown, name: string, instead: string): void {
  if (given !== token) {
    throw new TypeError(`a ${name} is made by ${instead}, not by its constructor`);
  }
}

/**
 * Whether `value` presents itself as a value of one of this library's classes, of this copy or
 * another, made by a constructor or not: what carries the tag of one. Of these, only a value this
 * copy made ({@link madeBy}) holds what the class's methods rely on. It never throws.
 */
export function carriesLibraryTag(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const tag = toStringTagOf(value);
  return typeof tag === "string" && tag.startsWith(PREFIX);
}
/** The `Symbol.toStringTag` of this library's class `name`, the same in every copy of it. */
export function tagOf(name: string): string {
  return PREFIX + name;
}

/** Gives the class `type` the tag of this library's class `name`, held on its prototype. */
export function tagged(type: Function & { readonly prototype: object }, name: string): void {
  Object.defineProperty(type.prototype, Symbol.toStringTag, { value: tagOf(name) });
}

/**
 * Whether `value` is an instance of `type`, this copy's class `name`, that its constructor made,
 * as an input or an argument is checked. The class is typed by its prototype, since a class with a
 * private constructor is no type `new` can be asked of.
 *
 * @throws {TypeError} where it carries the class's name and no constructor of this copy made it:
 *   another copy made it, or `Object.create` did
 */
export function ofThisCopy<T extends object>(value: unknown, type: Function & { readonly prototype: T }, name: string): value is T {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (madeBy(value) === type) {
    return true;
  }
  if (toStringTagOf(value) === PREFIX + name) {
    throw new TypeError(
      value instanceof type
        ? `an object with the prototype of a ${name} that no constructor made, which holds none of what a ${name} holds`
        : `a ${name} made by another copy of @raoh/core: a library built on Raoh and the application using it have to `
          + "share one, which the library's peer dependency on @raoh/core gives them",
    );
  }
  return false;
}

/**
 * Whether `value` was made by the constructor of `type` itself, and of no class that extends it:
 * what reads a value as data reads one of this library's values through the library's own code,
 * and a subclass's methods are the program's. It never throws: what is not such a value, one of
 * another copy included, is not.
 */
export function isExactly<T extends object>(value: unknown, type: Function & { readonly prototype: T }): value is T {
  return madeBy(value) === type && Object.getPrototypeOf(value) === type.prototype;
}

/**
 * The words for `value` where it carries the name of one of this library's classes and no
 * constructor of this copy made it, and `undefined` otherwise. It never throws.
 */
export function unmadeWords(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || madeBy(value) !== undefined) {
    return undefined;
  }
  const tag = toStringTagOf(value);
  return typeof tag === "string" && tag.startsWith(PREFIX)
    ? `a ${tag.slice(PREFIX.length)} no constructor of this copy of @raoh/core made: another copy made it, `
      + "or Object.create did"
    : undefined;
}

/**
 * Whether `value` was made by the constructor of `type`, as the constructor of a class that
 * extends it calls it. It never throws.
 */
export function isMadeAs<T extends object>(value: unknown, type: Function & { readonly prototype: T }): value is T {
  return madeBy(value) === type;
}

/**
 * {@link isExactly}, where `value` is an input or an argument: one of the class of that name
 * another copy has is refused.
 *
 * @throws {TypeError} where it is an instance of the class of that name another copy has
 */
export function exactlyOf<T extends object>(value: unknown, type: Function & { readonly prototype: T }, name: string): value is T {
  return ofThisCopy(value, type, name) && isExactly(value, type);
}
