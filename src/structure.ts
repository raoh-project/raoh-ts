// The decoders that build structure: lists, maps, objects and their fields, and the choices
// between decoders.

import { elements as arrayElements, func, message as givenMessage, option, text, texts, withMethods } from "./arguments.ts";
import { isExactly } from "./copy.ts";
import {
  Around,
  Chain,
  Decoder,
  type Run,
  asTheProgram,
  decoder,
  decoderOf,
  holeIn,
  inOneSaying,
  readerOf,
  sayHolder,
  sayerOf,
  sayingOfTheLibrary,
} from "./decoder.ts";
import { elementsOf, isObject, kindOf, memberOf, membersOf } from "./input.ts";
import { type Failed, Issue, Issues, type Result, failed, ok } from "./issue.ts";
import { GETTER, boundTo, eachEntryOf, elementAt, inheritedProperty, isMap, isRecord, ownProperties } from "./data.ts";
import { type Comparand, Comparison, comparand, compareCodePoints, includesSame, keyOf, sameRun } from "./meta.ts";
import { described, describedMeta } from "./metadata.ts";
import { type Path, pathArgument } from "./path.ts";
import { string } from "./scalars.ts";
import { SameIndex, ValueSet, valueSetMembers } from "./set.ts";

const REQUIRED = new Issue("required");

function typeMismatch(expected: string, input: unknown): Issue {
  return new Issue("type_mismatch", { meta: { expected, actual: kindOf(input) } });
}

/** What a decoder's step gives: absent or null is `required`, another kind than `kind` a `type_mismatch`. */
function present(input: unknown, path: Path, kind: string, expected: string): Issue | undefined {
  if (input === undefined || input === null) {
    return REQUIRED.under(path);
  }
  return kindOf(input) === kind ? undefined : typeMismatch(expected, input).under(path);
}

/** Every value's result, as one: the values where all succeeded, and otherwise every issue in order. */
function gathered<T>(results: readonly Result<T>[]): Result<T[]> {
  const issues: Issue[] = [];
  const values: T[] = [];
  for (const result of results) {
    if (result.issues === undefined) {
      values.push(result.value);
    } else {
      issues.push(...result.issues);
    }
  }
  return issues.length > 0 ? failed(issues) : ok(values);
}

/** An element a list decoder is to find: what it compares with, and what its issue says. */
interface Required {
  readonly compared: Comparand;
  readonly expected: unknown;
}

/** A decoder of lists, with the operations on lists. */
export class ListDecoder<E> extends Chain<E[]> {
  readonly #element: Decoder<E>;
  readonly #says: (value: unknown) => unknown;

  constructor(run: Run<E[]>, element: Decoder<E>) {
    super(run);
    this.#element = decoderOf(element, "the element decoder");
    this.#says = sayerOf(element, "the element decoder");
  }

  /** A decoder of this class, with this element decoder, that reads as `run` does. */
  protected derive(run: Run<E[]>): this {
    return new (this.constructor as new (run: Run<E[]>, element: Decoder<E>) => this)(run, this.#element);
  }

  /**
   * A list of what the element decoder says of each element, each element read as the list holds
   * it, so that nothing of the program's runs. A list held in many places is said once, as is each
   * part of it, so a value that shares its parts is said in time that grows with its parts. Where
   * `value` is no list of the model, a list with a hole or a getter, or no array, it is given as it
   * is, for the issue to name.
   */
  metaValue(value: E[]): unknown {
    return Array.isArray(value) ? sayHolder(this, value, this.#say) : value;
  }

  #say(value: E[]): unknown {
    if (holeIn(value)) {
      return value;
    }
    const said: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const element = elementAt(value, i);
      if (element === GETTER) {
        return value;
      }
      said.push(this.#says(element));
    }
    return said;
  }

  /** Gives `too_small.nonempty` where there is no element. */
  nonempty(message?: string): this {
    return this.check(
      (list) =>
        list.length === 0 ? new Issue("too_small", { messageKey: "too_small.nonempty", meta: { min: 1, actual: 0 } }) : undefined,
      message,
    );
  }

  /** Gives `too_small` where there are fewer than `min` elements. */
  minSize(min: number, message?: string): this {
    return this.check(
      (list) => (list.length < min ? new Issue("too_small", { meta: { min, actual: list.length } }) : undefined),
      message,
    );
  }

  /** Gives `too_big` where there are more than `max` elements. */
  maxSize(max: number, message?: string): this {
    return this.check(
      (list) => (list.length > max ? new Issue("too_big", { meta: { max, actual: list.length } }) : undefined),
      message,
    );
  }

  /** Gives `invalid_size` unless there are exactly `size` elements. */
  fixedSize(size: number, message?: string): this {
    return this.check(
      (list) => (list.length !== size ? new Issue("invalid_size", { meta: { expected: size, actual: list.length } }) : undefined),
      message,
    );
  }

  /**
   * Gives `duplicate_element` where an element occurs more than once, compared as the value model
   * compares them. `duplicates` lists each such element once, in the order of the occurrences that
   * first make them duplicates.
   */
  unique(message?: string): this {
    return this.check((list) => {
      const duplicates = duplicatesIn(list);
      return duplicates.length > 0
        ? new Issue("duplicate_element", { meta: describedMeta({ duplicates: inOneSaying(() => duplicates.map((d) => this.#says(d))) }) })
        : undefined;
    }, message);
  }

  /**
   * Gives `missing_element` unless `element` occurs, compared as the value model compares them.
   * What is compared with and what the issue says are both fixed when the decoder is made, each
   * from `element` as it is then, so changing it afterwards changes neither.
   */
  contains(element: E, message?: string): this {
    const { compared, expected } = this.#required(element, "the element contains requires");
    return this.check(
      (list) => (includesSame(list, compared) ? undefined : new Issue("missing_element", { meta: describedMeta({ expected }) })),
      message,
    );
  }

  /**
   * Gives `missing_elements` unless every element of `elements` occurs; `missing` lists, in the
   * order given, each that does not, as many times as it was given. Each element is fixed when the
   * decoder is made, as {@link contains} fixes its one.
   */
  containsAll(elements: readonly E[], message?: string): this {
    const given = arrayElements(elements, "the elements containsAll requires");
    const required = inOneSaying(() => given.map((element, i) => this.#required(element, `the element containsAll requires at ${i}`)));
    if (required.length === 0) {
      throw new RangeError("containsAll takes at least one element");
    }
    // The required elements that have a key, as classes of the same, so that each element of a
    // list is looked for once among them by its key. One without a key may hold a value outside the
    // model, which can change after the decoder is made, so it is compared with the list's elements
    // at each decode, as `contains` compares its one, and is in no class (-1).
    const classes = new SameIndex<Comparand>();
    const sameAtBuild = sameRun();
    const classOf = required.map(({ compared }) => (keyOf(compared) === undefined ? -1 : classes.add(compared, sameAtBuild)));
    return this.check((list) => {
      const comparison = new Comparison();
      // An element of the list is compared with a required one, as `contains` compares them.
      const sameAsRequired = (member: unknown, value: unknown): boolean => comparison.same(value, member);
      const found = new Set<number>();
      for (let i = 0; i < list.length && found.size < classes.size; i += 1) {
        const at = classes.classOf(list[i], sameAsRequired);
        if (at >= 0) {
          found.add(at);
        }
      }
      const missing = required.filter(({ compared }, i) => {
        const at = classOf[i] as number;
        return at < 0 ? !list.some((each) => comparison.same(each, compared)) : !found.has(at);
      });
      return missing.length > 0
        ? new Issue("missing_elements", {
          meta: describedMeta({ expected: required.map((r) => r.expected), missing: missing.map((r) => r.expected) }),
        })
        : undefined;
    }, message);
  }

  /**
   * `element`, a value the decoder is to find, fixed twice over where it is given, since a value is
   * compared and described by two different questions: as {@link same} compares it, and as this
   * decoder's {@link Decoder.metaValue} says it in an issue, which is handed `element` itself, a value
   * of the type it takes.
   *
   * @throws {TypeError} where `element` is a getter
   */
  #required(element: unknown, what: string): Required {
    if (element === GETTER) {
      throw new TypeError(`${what} is a getter, which is code and no element`);
    }
    return { compared: comparand(element), expected: described(this.#says(element)) };
  }

  /** A decoder giving the set of the elements, compared as the value model compares them. */
  toSet(): Decoder<ValueSet<E>> {
    return new SetDecoder(this.convert((list) => ok(ValueSet.of(list))), this.#element);
  }
}

/** A decoder of sets, whose members an issue holds as the element decoder says them. */
class SetDecoder<E> extends Chain<ValueSet<E>> {
  readonly #element: Decoder<E>;
  readonly #says: (value: unknown) => unknown;

  constructor(run: Run<ValueSet<E>>, element: Decoder<E>) {
    super(run);
    this.#element = element;
    this.#says = sayerOf(element, "the element decoder");
  }

  protected derive(run: Run<ValueSet<E>>): this {
    return new SetDecoder(run, this.#element) as this;
  }

  /**
   * The members, each as the element decoder says it. Where two are said alike they are still two,
   * and the set is held as the list of them; where `value` is no set this copy made, it is given as
   * it is, for the issue to name.
   */
  metaValue(value: ValueSet<E>): unknown {
    return isExactly(value, ValueSet) ? sayHolder(this, value, this.#say) : value;
  }

  #say(set: ValueSet<E>): unknown {
    const members = valueSetMembers(set) as readonly E[];
    const said = members.map((member) => this.#says(member));
    // Comparing what was said may ask an `equals` of the program's, which is given what was said.
    const kept = asTheProgram(ValueSet.of, ValueSet, said) as ValueSet<unknown>;
    return kept.size === said.length ? kept : said;
  }
}

/** The elements that occur more than once, each once, in the order their second occurrences come in. */
function duplicatesIn<E>(list: readonly E[]): E[] {
  const duplicates: E[] = [];
  const seen: E[] = [];
  const seenKeys = new Set<string>();
  const reported = new Set<string>();
  const comparison = new Comparison();
  const same = (a: unknown, b: unknown): boolean => comparison.same(a, b);
  const occurs = (values: readonly unknown[], value: unknown): boolean => values.some((each) => same(each, value));
  for (const element of list) {
    const key = keyOf(element);
    if (key !== undefined) {
      if (seenKeys.has(key) && !reported.has(key)) {
        duplicates.push(element);
        reported.add(key);
      }
      seenKeys.add(key);
      continue;
    }
    if (occurs(seen, element) && !occurs(duplicates, element)) {
      duplicates.push(element);
    }
    seen.push(element);
  }
  return duplicates;
}

/** A decoder of a JSON array, each element read with `element` at the path of its index. */
export function list<E>(element: Decoder<E>): ListDecoder<E> {
  const reads = readerOf(element);
  return new ListDecoder((input, path) => {
    const wrong = present(input, path, "array", "array");
    if (wrong !== undefined) {
      return failed(wrong);
    }
    // A loop rather than `map`, so a list within a list costs the stack no frame of `map`'s.
    const items = elementsOf(input as unknown[]);
    const results: Result<E>[] = [];
    for (let i = 0; i < items.length; i += 1) {
      results.push(reads(items[i], path.child(i)));
    }
    return gathered(results);
  }, element);
}

/** A decoder of maps, with the operations on maps. */
export class DictDecoder<E> extends Chain<Map<string, E>> {
  readonly #value: Decoder<E> | undefined;
  readonly #says: ((value: unknown) => unknown) | undefined;

  /**
   * A decoder reading as `run` does, whose maps an issue holds with each member's value as `value`
   * says it, or as {@link Decoder.metaValue} holds a value no decoder says its own way where none is
   * given.
   */
  constructor(run: Run<Map<string, E>>, value?: Decoder<E>) {
    super(run);
    this.#value = value === undefined ? undefined : decoderOf(value, "the decoder of the values");
    this.#says = value === undefined ? undefined : sayerOf(value, "the decoder of the values");
  }

  /** A decoder of this class, with this value decoder, that reads as `run` does. */
  protected derive(run: Run<Map<string, E>>): this {
    return new (this.constructor as new (run: Run<Map<string, E>>, value?: Decoder<E>) => this)(run, this.#value);
  }

  /**
   * A map of each member's value as the value decoder says it, each read as the map holds it. Where
   * `value` is no map, it is given as it is, for the issue to name.
   */
  metaValue(value: Map<string, E>): unknown {
    return this.#says !== undefined && isMap(value) ? sayHolder(this, value, this.#say) : super.metaValue(value);
  }

  #say(map: Map<string, E>): unknown {
    const says = this.#says as (value: unknown) => unknown;
    const said = new Map<string, unknown>();
    for (const [name, member] of eachEntryOf(map)) {
      said.set(name, says(member));
    }
    return said;
  }

  /** Gives `too_small.nonempty` where there is no member. */
  nonempty(message?: string): this {
    return this.check(
      (map) =>
        map.size === 0 ? new Issue("too_small", { messageKey: "too_small.nonempty", meta: { min: 1, actual: 0 } }) : undefined,
      message,
    );
  }

  /** Gives `too_small` where there are fewer than `min` members. */
  minSize(min: number, message?: string): this {
    return this.check(
      (map) => (map.size < min ? new Issue("too_small", { meta: { min, actual: map.size } }) : undefined),
      message,
    );
  }

  /** Gives `too_big` where there are more than `max` members. */
  maxSize(max: number, message?: string): this {
    return this.check(
      (map) => (map.size > max ? new Issue("too_big", { meta: { max, actual: map.size } }) : undefined),
      message,
    );
  }

  /** Gives `invalid_size` unless there are exactly `size` members. */
  fixedSize(size: number, message?: string): this {
    return this.check(
      (map) => (map.size !== size ? new Issue("invalid_size", { meta: { expected: size, actual: map.size } }) : undefined),
      message,
    );
  }
}

/** A decoder of a JSON object, each member's value read with `value` at the path of its name, in a `Map` in member order. */
export function dict<E>(value: Decoder<E>): DictDecoder<E> {
  const reads = readerOf(value);
  return new DictDecoder((input, path) => {
    const wrong = present(input, path, "object", "object");
    if (wrong !== undefined) {
      return failed(wrong);
    }
    const members = membersOf(input as object);
    const results: Result<E>[] = [];
    for (const [name, member] of members) {
      results.push(reads(member, path.child(name)));
    }
    const read = gathered(results);
    return read.issues === undefined ? ok(new Map(members.map(([name], i) => [name, read.value[i] as E]))) : read;
  }, value);
}

/** Reads how a field reads; the class hands it over in its static block. */
let runOfField: <T>(field: Field<T>) => Run<T>;

/** The `says` this library gives its fields, which call the program's code only as a decoder's sayer does. */
const LIBRARY_FIELD_SAYINGS = new WeakSet<object>();

/** `says` recorded as one of this library's. */
function libraryFieldSaying<T>(says: (value: T) => unknown): (value: T) => unknown {
  LIBRARY_FIELD_SAYINGS.add(says);
  return says;
}

/**
 * A field of an object decoder: what it reads of the object, the member it names, if one, and how
 * an issue holds the value it gives.
 */
export class Field<T> {
  readonly #run: Run<T>;
  /** Typed as taking `never`, so that a field of any value is a field of unknown values. */
  readonly #says: ((value: never) => unknown) | undefined;
  /** The member the field reads; `undefined` for a flat field, which reads the whole input. */
  readonly name: string | undefined;

  /**
   * A field reading as `run` does, whose values an issue holds as `says` gives them, or as
   * {@link Decoder.metaValue} holds a value no decoder says its own way where none is given.
   */
  constructor(name: string | undefined, run: Run<T>, says?: (value: T) => unknown) {
    this.name = name === undefined ? undefined : text(name, "a field name");
    this.#run = func(run, "a field's run");
    this.#says = says === undefined ? undefined : func<(value: T) => unknown>(says, "a field's says");
    // The name is what `strict` knows the field by: readonly holds only in TypeScript.
    Object.freeze(this);
  }

  static {
    runOfField = (field) => field.#run;
  }

  /** Reads the field of `input`, which is the object at `path`. */
  readAt(input: unknown, path: Path): Result<T> {
    pathArgument(path);
    return this.#run(input, path);
  }

  /**
   * A value this field gives, as an issue's metadata holds it: as the decoder it reads with says it.
   * A `says` of the program's is called as the program's code, which a saying it asks for gives a
   * value of its own.
   */
  metaValue(value: T): unknown {
    const says = this.#says;
    if (says === undefined) {
      return described(value);
    }
    return LIBRARY_FIELD_SAYINGS.has(says) ? (says as (value: T) => unknown)(value) : asTheProgram(says, undefined, value);
  }
}

sayingOfTheLibrary(Field.prototype.metaValue);

/** How `field` reads, as {@link readerOf} gives how a decoder reads. */
function readerOfField<T>(field: Field<T>, what: string): Run<T> {
  const readAt = inheritedProperty(withMethods(field, what, "readAt", "metaValue"), "readAt") as Field<T>["readAt"];
  return field instanceof Field && readAt === Field.prototype.readAt ? runOfField(field) : boundTo(readAt, field);
}

/**
 * A required field: the member `name` read with `decoder` at the member's path, an absent member
 * handed to it as absent. Where the input is not an object, `type_mismatch` (expected `object`)
 * at the member's path.
 */
export function field<T>(name: string, decoder: Decoder<T>): Field<T> {
  const reads = readerOf(decoder);
  return new Field(name, (input, path) => {
    const at = path.child(name);
    if (!isObject(input)) {
      return failed(typeMismatch("object", input).under(at));
    }
    return reads(memberOf(input, name), at);
  }, libraryFieldSaying(sayerOf(decoder, "a decoder")));
}

/** An optional field: `undefined` where the member is absent or the input is not an object, and otherwise the member read with `decoder`. */
export function optionalField<T>(name: string, decoder: Decoder<T>): Field<T | undefined> {
  const reads = readerOf(decoder);
  const says = sayerOf(decoder, "a decoder");
  return new Field(name, (input, path) => {
    const member = isObject(input) ? memberOf(input, name) : undefined;
    return member === undefined ? ok(undefined) : reads(member, path.child(name));
  }, libraryFieldSaying((value) => (value === undefined ? value : says(value))));
}

/** Whether a member was absent, null, or present with a value. */
export type Presence<T> =
  | { readonly state: "absent" }
  | { readonly state: "null" }
  | { readonly state: "present"; readonly value: T };

/** The presence of a member that is not there. */
export const ABSENT: Presence<never> = Object.freeze({ state: "absent" });

/** The presence of a member that is JSON null. */
export const NULL: Presence<never> = Object.freeze({ state: "null" });

/** The presence of a member that has a value. */
export function presentWith<T>(value: T): Presence<T> {
  return { state: "present", value };
}

/**
 * A field that tells absence from null: absent where the member is absent or the input is not an
 * object, null where the member is JSON null, and otherwise the member read with `decoder`.
 */
export function optionalNullableField<T>(name: string, decoder: Decoder<T>): Field<Presence<T>> {
  const reads = readerOf(decoder);
  const says = sayerOf(decoder, "a decoder");
  return new Field(name, (input, path) => {
    const member = isObject(input) ? memberOf(input, name) : undefined;
    if (member === undefined) {
      return ok(ABSENT);
    }
    if (member === null) {
      return ok(NULL);
    }
    const read = reads(member, path.child(name));
    return read.issues === undefined ? ok(presentWith(read.value)) : read;
  }, libraryFieldSaying((presence) => {
    // Read as it holds its members, so that a presence the program made runs none of its code.
    const value = isRecord(presence) && inheritedProperty(presence, "state") === "present" && Object.hasOwn(presence, "value")
      ? inheritedProperty(presence, "value")
      : GETTER;
    return value === GETTER ? described(presence) : presentWith(says(value));
  }));
}

/** A field that reads the whole input with `decoder`, not a member of it. */
export function flat<T>(decoder: Decoder<T>): Field<T> {
  return new Field(undefined, readerOf(decoder), libraryFieldSaying(sayerOf(decoder, "a decoder")));
}

type Values<F extends readonly Field<unknown>[]> = { -readonly [K in keyof F]: F[K] extends Field<infer T> ? T : never };

/**
 * A decoder of objects, giving the values of its fields in the order they are declared. Every
 * field is read and every failing one's issues given, in that order.
 */
export class ObjectDecoder<T extends readonly unknown[]> extends Chain<T> {
  readonly #fields: readonly Field<unknown>[];
  readonly #says: readonly ((value: unknown) => unknown)[];

  /**
   * A decoder of `fields`, reading each in turn; or, where `run` is given, as `run` does, a decoder
   * of the same fields that checks more, as {@link Chain.derive} makes one.
   */
  constructor(fields: readonly Field<unknown>[], run?: Run<T>) {
    const given = arrayElements(fields, "the fields") as Field<unknown>[];
    const reads = given.map((field, i) => readerOfField(field, `the field at ${i}`));
    super(run ?? ((input, path) => {
      const results: Result<unknown>[] = [];
      for (const read of reads) {
        results.push(read(input, path));
      }
      return gathered(results) as Result<T>;
    }));
    this.#fields = given;
    this.#says = given.map((field, i) => sayerOf(field, `the field at ${i}`));
  }

  /** A decoder of this class, with these fields, that reads as `run` does. */
  protected derive(run: Run<T>): this {
    return new (this.constructor as new (fields: readonly Field<unknown>[], run: Run<T>) => this)(this.#fields, run);
  }

  /**
   * The values of the fields, each as its field says it. Where `value` is not such a tuple, it is
   * given as it is, for the issue to name.
   */
  metaValue(value: T): unknown {
    return Array.isArray(value) && value.length === this.#fields.length ? sayHolder(this, value, this.#say) : value;
  }

  #say(value: T): unknown {
    if (holeIn(value)) {
      return value;
    }
    const said: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const part = elementAt(value, i);
      if (part === GETTER) {
        return value;
      }
      said.push((this.#says[i] as (value: unknown) => unknown)(part));
    }
    return said;
  }

  /**
   * This decoder, giving `unknown_field` for every member of an object input that no field names.
   *
   * @throws {TypeError} where a field is flat, since the members it reads cannot be told
   */
  strict(): Decoder<T> {
    const names = this.#fields.map((f, i) => {
      const name = option(f, "name", `the field at ${i}`);
      if (name === undefined) {
        throw new TypeError("a strict object cannot have a flat field");
      }
      return name;
    });
    return strict(this, names as string[]);
  }
}

/** A decoder of objects whose fields are `fields`, giving their values as a tuple, in order. */
export function object<const F extends readonly Field<unknown>[]>(...fields: F): ObjectDecoder<Values<F>> {
  return new ObjectDecoder(fields);
}

/**
 * `inner`, and where the input is an object, `unknown_field` at every member not among `known`
 * that `inner` has not already reported unknown, in member order, after `inner`'s issues. Nested,
 * the innermost that does not know a member reports it, and only members every one knows are
 * accepted.
 */
export function strict<T>(inner: Decoder<T>, known: readonly string[]): Decoder<T> {
  const knownNames = new Set(texts(known, "a known field"));
  const reads = readerOf(inner);
  // The value it gives is the one `inner` gave, and is said as `inner` says it.
  return new Around(inner as Decoder<NonNullable<T>>, (input, path) => {
    const read = reads(input, path);
    if (!isObject(input)) {
      return read;
    }
    const before = read.issues?.list ?? [];
    // The paths `inner` reported unknown, as the pointers they write, which tell paths apart as
    // their segments do; read the first time a member is not known.
    let reported: Set<string> | undefined;
    const unknown: Issue[] = [];
    for (const [name] of membersOf(input)) {
      if (knownNames.has(name)) {
        continue;
      }
      const at = path.child(name);
      reported ??= new Set(before.filter((issue) => issue.messageKey === "unknown_field").map((issue) => issue.path.toString()));
      if (reported.has(at.toString())) {
        continue;
      }
      unknown.push(new Issue("unknown_field", { meta: { field: name } }).under(at));
    }
    return unknown.length === 0 ? read : failed([...before, ...unknown]);
  });
}

/** What `enumOf` and `literal` are made with, beside their values. */
export interface ReadWith {
  /** The decoder the string is read with; `string()` when none is given. */
  readonly string?: Decoder<string>;
  /** The sentence of the issue the decoder gives itself. */
  readonly message?: string;
}

/**
 * A decoder of one of `symbols`: the string `options.string` reads, matched with A-Z read as a-z,
 * given as the symbol is declared. Anything else gives `invalid_format.enum`, listing the symbols
 * lower-cased, in code point order.
 *
 * @throws {RangeError} where two symbols are the same once A-Z are read as a-z
 */
export function enumOf<const S extends readonly string[]>(symbols: S, options: ReadWith = {}): Decoder<S[number]> {
  const byFolded = new Map<string, S[number]>();
  for (const symbol of texts(symbols, "a symbol") as S[number][]) {
    const folded = asciiLower(symbol);
    if (byFolded.has(folded)) {
      throw new RangeError(`${symbol} is the same symbol as ${byFolded.get(folded)} with A-Z read as a-z`);
    }
    byFolded.set(folded, symbol);
  }
  const allowed = [...byFolded.keys()].sort(compareCodePoints);
  return chained(options, (s) => {
    const symbol = byFolded.get(asciiLower(s));
    return symbol === undefined
      ? failed(new Issue("invalid_format", { messageKey: "invalid_format.enum", meta: { allowed } }))
      : ok(symbol);
  });
}

/** A decoder of the string `expected`, read with `options.string`; anything else gives `invalid_format.literal`. */
export function literal<const L extends string>(expected: L, options: ReadWith = {}): Decoder<L> {
  text(expected, "the literal");
  return chained(options, (s) =>
    s === expected
      ? ok(expected)
      : failed(new Issue("invalid_format", { messageKey: "invalid_format.literal", meta: { expected } })),
  );
}

/** `first`, then `f` of its value, the issues `f` gives at the decoder's path with `message` as their sentence where one is given. */
/** A decoder of what `f` makes of the string `options.string` reads, its issues given `options.message`. */
function chained<T>(options: ReadWith, f: (value: string) => Result<T>): Decoder<T> {
  const first = (option(options, "string", "the options") ?? string()) as Decoder<string>;
  const message = givenMessage(option(options, "message", "the options"));
  const reads = readerOf(first);
  return decoder((input, path) => {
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
  });
}

function asciiLower(s: string): string {
  return s.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
}

type Variants = Readonly<Record<string, Decoder<unknown>>>;
type VariantValue<V extends Variants> = { [K in keyof V]: V[K] extends Decoder<infer T> ? T : never }[keyof V];

/**
 * The variants a decoder chooses among, read once where the decoder is made: changing the object
 * they were given in afterwards changes neither which tags there are nor what an issue lists.
 */
class Choices {
  /** How each variant reads, by its tag. */
  readonly #byTag = new Map<string, Run<unknown>>();
  readonly #notAllowed: Issue;

  /**
   * @throws {TypeError} where a variant is named with what is not text, which an issue cannot
   *   list, or is a getter, which is code and no variant
   */
  constructor(variants: Variants) {
    for (const [tag, variant] of ownProperties(variants)) {
      if (variant === GETTER) {
        throw new TypeError(`the variant ${JSON.stringify(tag)} is a getter, which is code and no decoder`);
      }
      this.#byTag.set(text(tag, "a variant name"), readerOf(variant as Decoder<unknown>));
    }
    this.#notAllowed = new Issue("not_allowed", { meta: { allowed: [...this.#byTag.keys()].sort(compareCodePoints) } });
  }

  /** How the variant `tag` names reads, if one does. */
  variantFor(tag: string): Run<unknown> | undefined {
    return this.#byTag.get(tag);
  }

  /** The `not_allowed` of a tag that names no variant. */
  get notAllowed(): Issue {
    return this.#notAllowed;
  }
}

/**
 * A decoder of the variant the member `fieldName` names: the tag read as a string, and the whole
 * input read with that variant. A tag that names none gives `not_allowed` at the tag's path, the
 * variants' names in code point order.
 */
export function discriminate<const V extends Variants>(fieldName: string, variants: V): Decoder<VariantValue<V>> {
  const choices = new Choices(variants);
  const tag = readerOfField(field(fieldName, string()), "the tag's field");
  return decoder((input, path) => {
    const read = tag(input, path);
    if (read.issues !== undefined) {
      return read as Failed;
    }
    const variant = choices.variantFor(read.value as string);
    if (variant === undefined) {
      return failed(choices.notAllowed.under(path.child(fieldName)));
    }
    return variant(input, path) as Result<VariantValue<V>>;
  });
}

/**
 * As {@link discriminate}, the tag being what `tag` gives for the whole input, its issues given
 * as they are; a tag that names no variant gives `not_allowed` at the path of `fieldName`.
 */
export function discriminateBy<const V extends Variants>(
  fieldName: string,
  tag: Decoder<string>,
  variants: V,
): Decoder<VariantValue<V>> {
  text(fieldName, "the tag field");
  const choices = new Choices(variants);
  const tagged = readerOf(tag);
  return decoder((input, path) => {
    const read = tagged(input, path);
    if (read.issues !== undefined) {
      return read;
    }
    const variant = choices.variantFor(read.value);
    if (variant === undefined) {
      return failed(choices.notAllowed.under(path.child(fieldName)));
    }
    return variant(input, path) as Result<VariantValue<V>>;
  });
}

type Candidate<D> = D extends Decoder<infer T> ? T : never;

/**
 * A decoder trying each candidate in turn on the same input, giving the first success. Where all
 * fail, `one_of_failed` at the input's path, its `candidates` listing each one's issues by index.
 */
export function oneOf<const D extends readonly Decoder<unknown>[]>(...candidates: D): Decoder<Candidate<D[number]>> {
  if (candidates.length === 0) {
    throw new RangeError("oneOf takes at least one decoder");
  }
  const reads = candidates.map((candidate, i) => readerOf(candidate, `the candidate at ${i}`));
  return decoder((input, path) => {
    const failures: { candidate: number; issues: Issues }[] = [];
    for (let index = 0; index < reads.length; index += 1) {
      const read = (reads[index] as Run<unknown>)(input, path);
      if (read.issues === undefined) {
        return read as Result<Candidate<D[number]>>;
      }
      failures.push({ candidate: index, issues: read.issues });
    }
    return failed(new Issue("one_of_failed", { meta: describedMeta({ candidates: failures }) }).under(path));
  });
}

sayingOfTheLibrary(ListDecoder.prototype.metaValue);
sayingOfTheLibrary(SetDecoder.prototype.metaValue);
sayingOfTheLibrary(DictDecoder.prototype.metaValue);
sayingOfTheLibrary(ObjectDecoder.prototype.metaValue);
