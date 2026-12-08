// Reading what a value holds without running code of the program's.
//
// A getter, a `toString`, a `toJSON`, an `equals`, an iterator, a `Symbol.toStringTag` a class
// computes, and a method a subclass of `Map` overrides are code of the program's, which reading a
// value the usual way runs: it can throw, never return, change what it reads, or answer differently
// each time. This library reads a value it is handed by what the value holds instead: an own
// property whose descriptor holds a value, an element of an array by its index, the entries of a
// `Map` and the members of a `Set` by the methods of `Map` and `Set` themselves, and a value of one
// of its own classes through that class. A property that is a getter is not read: whoever reads
// says so.
//
// A function the program hands over is such a value too: its `call`, `apply` and `bind` are
// properties it may hold as anything, so it is called as the language calls a function, through
// {@link callFunction} or {@link boundTo}, and never asked for them.
//
// A `Proxy` runs one of its traps on each of these reads, and JavaScript gives no way to tell a
// proxy from what it stands for: a proxy is read as its traps answer, and what one throws is
// thrown.

const functionCall = Function.prototype.call;
const functionBind = Function.prototype.bind;
const reflectApply = Reflect.apply;

/**
 * `f` called with `self` as `this` and `args` as its arguments, as the language calls a function:
 * `Function.prototype.call` as it was when this module was read, bound to call the function it is
 * handed first, so that nothing of `f` is read, where `f.call` reads its `call`. Every function the
 * library calls with a `this` of its choosing is called through this or {@link boundTo}, its own
 * included.
 */
export const callFunction: (f: Function, self: unknown, ...args: unknown[]) => unknown = reflectApply(functionBind, functionCall, [
  functionCall,
]);

/**
 * `f` bound to `self`: a function that calls `f` with `self` as `this` and the arguments it is
 * given. It is `Function.prototype.call` bound to `f` and `self`, so it reads nothing of `f`, where
 * `f.bind` reads its `bind`, and binding `f` itself would read its `length` and its `name`; and a
 * call of it costs the stack what a call of `f.bind(self)` does.
 */
export function boundTo<F extends Function>(f: F, self: unknown): F {
  return reflectApply(functionBind, functionCall, [f, self]) as F;
}

const mapEntries = Map.prototype.entries;
const objectToString = Object.prototype.toString;
const mapGet = Map.prototype.get;
const setValues = Set.prototype.values;
const mapSize = Object.getOwnPropertyDescriptor(Map.prototype, "size")?.get as (this: object) => number;
const setSize = Object.getOwnPropertyDescriptor(Set.prototype, "size")?.get as (this: object) => number;

/**
 * Whether `value` holds what a `Map` holds, of whatever class: what `Map`'s own methods read. An
 * object with `Map.prototype` that `Map` did not make is no map, and nor is a `Proxy` of one;
 * `instanceof` reads only the prototype. It runs no code of the program's and never throws.
 */
export function isMap(value: unknown): value is ReadonlyMap<unknown, unknown> {
  return holdsSlot(mapSize, value);
}

/** Whether `value` holds what a `Set` holds, of whatever class, as {@link isMap} tells a map. */
export function isSet(value: unknown): value is ReadonlySet<unknown> {
  return holdsSlot(setSize, value);
}

function holdsSlot(size: (this: object) => number, value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  try {
    callFunction(size, value);
    return true;
  } catch {
    // The built-in getter refuses a receiver without its slot, and does nothing else.
    return false;
  }
}

/** What a getter is in place of the value it would give. */
export const GETTER: unique symbol = Symbol("getter");

/** The value of `value`'s own property `name`: `undefined` where it has none, and {@link GETTER} where it is a getter. */
export function ownProperty(value: object, name: string): unknown {
  const found = Object.getOwnPropertyDescriptor(value, name);
  if (found === undefined) {
    return undefined;
  }
  return "value" in found ? found.value : GETTER;
}

/**
 * The enumerable own properties of `value` named by strings, in the order `Object.entries` gives
 * them; a getter is {@link GETTER} in place of its value.
 */
export function ownProperties(value: object): [string, unknown][] {
  return [...eachOwnProperty(value)];
}

/**
 * The element of `array` at `index`: `undefined` where the array has none there, a hole, and
 * {@link GETTER} where it is a getter.
 */
export function elementAt(array: readonly unknown[], index: number): unknown {
  return ownProperty(array, String(index));
}

/**
 * Whether `array` has an index with no element, a hole, below its length. It is counted from the
 * indexes the array holds, so a sparse array of a large length is not walked index by index.
 */
export function hasHole(array: readonly unknown[]): boolean {
  let elements = 0;
  for (const key of Reflect.ownKeys(array)) {
    if (typeof key === "string" && INDEX.test(key) && Number(key) < array.length) {
      elements += 1;
    }
  }
  return elements !== array.length;
}

/** The text of an array index as JavaScript writes one: no sign, no leading zero. */
const INDEX = /^(?:0|[1-9][0-9]*)$/;

/** Whether `array` holds an element, or a getter, at `index`. */
export function holds(array: readonly unknown[], index: number): boolean {
  return Object.getOwnPropertyDescriptor(array, String(index)) !== undefined;
}

/** The entries of `map`, as `Map` itself holds them, whatever class extends it. */
export function entriesOf<K, V>(map: ReadonlyMap<K, V>): [K, V][] {
  return [...eachEntryOf(map)];
}

/** The entries of `map` one at a time, as `Map` itself holds them, whatever class extends it. */
export function eachEntryOf<K, V>(map: ReadonlyMap<K, V>): IterableIterator<[K, V]> {
  return callFunction(mapEntries, map) as IterableIterator<[K, V]>;
}

/** The members of `set` one at a time, as `Set` itself holds them, whatever class extends it. */
export function eachMemberOf<E>(set: ReadonlySet<E>): IterableIterator<E> {
  return callFunction(setValues, set) as IterableIterator<E>;
}

/**
 * The enumerable own properties of `value` named by strings, one at a time, in the order
 * `Object.entries` gives them; a getter is {@link GETTER} in place of its value. Only the names
 * are listed at once: a property is read when it is reached.
 */
export function* eachOwnProperty(value: object): Generator<[string, unknown]> {
  for (const name of Reflect.ownKeys(value)) {
    if (typeof name !== "string") {
      continue;
    }
    const found = Object.getOwnPropertyDescriptor(value, name);
    if (found !== undefined && found.enumerable === true) {
      yield [name, "value" in found ? found.value : GETTER];
    }
  }
}

/** The value `map` holds for `key`, as `Map` itself holds it. */
export function entryOf<K, V>(map: ReadonlyMap<K, V>, key: K): V | undefined {
  return callFunction(mapGet, map, key) as V | undefined;
}

/** The members of `set`, as `Set` itself holds them, whatever class extends it. */
export function membersOfSet<E>(set: ReadonlySet<E>): E[] {
  return [...(callFunction(setValues, set) as IterableIterator<E>)];
}

/**
 * The `Symbol.toStringTag` of `value`, found on it or its prototypes as `Object.prototype.toString`
 * finds it: `undefined` where none has one, and {@link GETTER} where the first that has one computes
 * it.
 */
export function toStringTagOf(value: object): unknown {
  return inheritedProperty(value, Symbol.toStringTag);
}

/**
 * The property `key` of `value`, own or inherited, as it is held: what it holds where it holds a
 * value, {@link GETTER} where a getter computes it, and `undefined` where there is none. It runs no
 * getter, where reading `value[key]` would.
 */
export function inheritedProperty(value: object, key: PropertyKey): unknown {
  for (let at: object | null = value; at !== null; at = Object.getPrototypeOf(at) as object | null) {
    const found = Object.getOwnPropertyDescriptor(at, key);
    if (found !== undefined) {
      return "value" in found ? found.value : GETTER;
    }
  }
  return undefined;
}

/**
 * Whether `value` is an object `Object.prototype.toString` calls `Object`: a plain object, one of no
 * prototype, or an instance of a class of the program's that gives itself no other name with
 * `Symbol.toStringTag`. A value that holds its data elsewhere — a `Date`, a `Map`, a `Set`, a
 * `String` or `Number` object, a typed array, a function — is called otherwise, by its slots or by
 * the tag its built-in prototype holds. One whose tag a getter computes is not one, as naming it
 * would run that getter. The tag is what the object says it is, read as it is held: one that holds
 * `Object` as its tag is called `Object`, whatever its slots.
 */
export function isRecord(value: unknown): value is object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return toStringTagOf(value) !== GETTER && callFunction(objectToString, value) === "[object Object]";
}

/**
 * Whether `value` is a plain object: one whose prototype is `Object.prototype`, or one of no
 * prototype. Such an object holds nothing but its properties, as an instance of a class may not: a
 * class can keep its state in private fields, which no reading of the object sees, and say what
 * its instances are in methods, which reading never runs.
 */
export function isPlainObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
}

/**
 * `value` as an error message names what it was handed: a value that is no object as `String`
 * writes it, and an object as an instance of its class, since writing it as text would run its
 * `toString`.
 */
export function inWords(value: unknown): string {
  return (typeof value === "object" && value !== null) || typeof value === "function" ? aNameOf(value) : String(value);
}

/** {@link nameOf} `value`, after the article it takes: `an Object`, `a Point`, `a string`. */
export function aNameOf(value: unknown): string {
  const name = nameOf(value);
  return `${/^[AEIOUaeiou]/.test(name) ? "an" : "a"} ${name}`;
}

/**
 * What `value` is, in JavaScript's words, for saying what was found where a value of the model was
 * to be: its type where it is no object, and otherwise the name of its class, read as it is held
 * (`Date`, `Point`), or `Object` where that is not held as a value or is no text.
 */
export function nameOf(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (typeof value !== "object") {
    return typeof value;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype === null) {
    return "Object";
  }
  const type = ownProperty(prototype, "constructor");
  const name = typeof type === "function" ? ownProperty(type, "name") : undefined;
  // The name is the program's: it is used only where it is text, which an issue holds.
  return typeof name === "string" && name !== "" && name.isWellFormed() ? name : "Object";
}
