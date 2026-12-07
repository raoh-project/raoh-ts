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

/** Every value one of this copy's constructors made. */
const made = new WeakSet<object>();

/**
 * Records `value` as made by its class's constructor, and freezes it. Each constructor calls this
 * last, once every field is set.
 */
export function madeHere<T extends object>(value: T): T {
  made.add(value);
  return Object.freeze(value);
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
 * Whether `value` is an instance of `type`, this copy's class `name`, as an input or an argument
 * is checked. The class is typed by its prototype, since a class with a private constructor is no
 * type `new` can be asked of.
 *
 * @throws {TypeError} where it is an instance of the class of that name another copy has
 */
export function ofThisCopy<T extends object>(value: unknown, type: Function & { readonly prototype: T }, name: string): value is T {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (value instanceof type) {
    return true;
  }
  if (toStringTagOf(value) === PREFIX + name) {
    throw new TypeError(
      `a ${name} made by another copy of @raoh/core: a library built on Raoh and the application using it have to `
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
  return typeof value === "object" && value !== null && made.has(value) && Object.getPrototypeOf(value) === type.prototype;
}

/**
 * The words for `value` where it is a value of one of this library's classes that another copy of
 * the library made, and `undefined` otherwise. It never throws.
 */
export function anotherCopys(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || made.has(value)) {
    return undefined;
  }
  const tag = toStringTagOf(value);
  return typeof tag === "string" && tag.startsWith(PREFIX)
    ? `a ${tag.slice(PREFIX.length)} made by another copy of @raoh/core`
    : undefined;
}

/**
 * Whether `value` was made by the constructor of `type`, as the constructor of a class that
 * extends it calls it. It never throws.
 */
export function isMadeAs<T extends object>(value: unknown, type: Function & { readonly prototype: T }): value is T {
  return typeof value === "object" && value !== null && made.has(value) && value instanceof type;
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
