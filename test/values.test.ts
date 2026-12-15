// What an issue holds once it is made, and how values are compared: the guarantees an issue's
// metadata and the value model's equality give, each against the ways a program can reach them.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Comparison, comparand } from "../src/meta.ts";
import {
  Chain,
  Decimal,
  Decoder,
  Field,
  Float,
  Issue,
  Instant,
  Issues,
  JsonNumber,
  ListDecoder,
  LocalDate,
  LocalDateTime,
  LocalTime,
  OffsetDateTime,
  lazy,
  Messages,
  Path,
  ValueSet,
  decimal,
  decoder,
  dict,
  discriminate,
  encode,
  enumOf,
  failed,
  field,
  flat,
  float,
  int,
  issueWire,
  list,
  literal,
  long,
  messageForm,
  object,
  ok,
  oneOf,
  optionalNullableField,
  parse,
  presentWith,
  recoverWith,
  type Result,
  same,
  strict,
  string,
} from "../src/index.ts";

/** Something that fails the test where it runs: what the library is not to run. */
function never(): never {
  throw new Error("the program's code ran");
}

test("holds metadata no one can change once the issue is made, a map as a record and a set as a ValueSet", () => {
  const map = new Map<string, unknown>([["a", 1]]);
  const set = new Set<unknown>([1, [2]]);
  const issue = new Issue("custom", { meta: { map, set, list: [map] } });
  const held = issue.meta as { map: Record<string, unknown>; set: ValueSet<unknown>; list: unknown[] };
  const before = JSON.stringify(issue);

  // What was handed over can change: the issue holds its own copy.
  map.set("b", () => 1);
  set.add(set);
  assert.equal(JSON.stringify(issue), before);

  // What the issue holds cannot.
  assert.ok(Object.isFrozen(held.map) && Object.isFrozen(held.list) && Object.isFrozen(held.set));
  assert.throws(() => {
    (held.map as Record<string, unknown>).self = held.map;
  }, TypeError);
  assert.throws(() => Object.defineProperty(held.set, "values", { value: never }), TypeError);
  assert.equal(JSON.stringify(issue), before);
  assert.equal(before, '{"path":"","code":"custom","messageKey":"custom","message":"validation failed: custom","meta":{"map":{"a":1},"set":[1,[2]],"list":[{"a":1}]}}');
});

test("holds a map only with text keys, so that no two keys are written as one", () => {
  for (const key of [1n, true, null, [1, 2]]) {
    const colliding = new Map<unknown, unknown>([[key, "kept"], [messageForm(key), "other"]]);
    assert.throws(() => new Issue("custom", { meta: { colliding } }), { name: "TypeError", message: /text keys/ });
  }
  // A decoder names such a map instead.
  const read = list(decoder(() => ok(new Map<unknown, unknown>([[1n, "a"], ["1", "b"]])))).contains(new Map()).decode([1]);
  assert.equal(read.issues?.list[0]?.code, "missing_element");
});

/** Values the program can hand over that test equality where it is easiest to get wrong. */
function corpus(): unknown[] {
  class Point {
    readonly #x: number;
    constructor(x: number) {
      this.#x = x;
    }
    equals(other: unknown): boolean {
      return other instanceof Point && other.#x === this.#x;
    }
  }
  class Identifier {
    readonly #id: number;
    constructor(id: number) {
      this.#id = id;
    }
    get id(): number {
      return this.#id;
    }
  }
  const cycle: Record<string, unknown> = { q: 1 };
  cycle.self = cycle;
  const other: Record<string, unknown> = { q: 1 };
  other.self = other;
  const holdsCycle: Record<string, unknown> = { self: cycle, q: 1 };
  const hole: unknown[] = [];
  hole[1] = 1;
  const twin = { x: 1 };
  return [
    0, -0, NaN, 1, 1n, "1", "\ud800", null, undefined, true,
    new Float(0.1, 32), new Float(0.1, 64), Decimal.parse("1.5"), Decimal.parse("1.50"), Decimal.parse("1.5"),
    LocalDate.parse("2026-12-07"), LocalDate.parse("2026-12-07"),
    [1, 2], [1, 2], [2, 1], [[1]], [[1]], hole, [undefined],
    { x: 1 }, { x: 1 }, { x: 2 }, Object.assign(Object.create(null), { x: 1 }), new Map([["x", 1]]),
    new Set([{ x: 1 }, { x: 1 }]), new Set([{ x: 1 }, { x: 2 }]), new Set([{ x: 1 }]), ValueSet.of([{ x: 1 }]),
    new Map([["a", { id: 1 }], ["b", { id: 1 }]]), new Map<unknown, unknown>([[{ id: 1 }, "x"], [{ id: 1 }, "x"]]),
    new Point(1), new Point(1), new Point(2), new Identifier(1), new Identifier(2),
    cycle, other, holdsCycle, { self: cycle, q: 1 }, [twin, twin], [{ x: 1 }, { x: 1 }],
    Object.defineProperty({ x: 1 }, "y", { get: never, enumerable: true }),
    new Date(0), Object.defineProperty(new Date(0), Symbol.toStringTag, { value: "Object" }),
    () => 1, Symbol("s"),
  ];
}

test("compares by an equivalence: every value is itself, and every pair and chain agrees", () => {
  const values = corpus();
  const answers = values.map((a) => values.map((b) => same(a, b)));
  // A value fixed to be compared with is compared as the value it was fixed from, on either side.
  const fixed = values.map((value) => comparand(value));
  const comparison = new Comparison();
  values.forEach((a, i) => {
    assert.equal(answers[i]?.[i], true, `reflexive at ${i}: ${messageForm(a)}`);
    values.forEach((b, j) => {
      assert.equal(comparison.same(fixed[i], b), answers[i]?.[j], `fixed on the left at ${i}, ${j}`);
      assert.equal(comparison.same(a, fixed[j]), answers[i]?.[j], `fixed on the right at ${i}, ${j}`);
      assert.equal(comparison.same(fixed[i], fixed[j]), answers[i]?.[j], `fixed on both sides at ${i}, ${j}`);
      assert.equal(answers[i]?.[j], answers[j]?.[i], `symmetric at ${i}, ${j}`);
      if (answers[i]?.[j] === true) {
        values.forEach((_, k) => {
          if (answers[j]?.[k] === true) {
            assert.equal(answers[i]?.[k], true, `transitive at ${i}, ${j}, ${k}`);
          }
        });
      }
    });
  });
});

test("compares sets and maps of the model by their members, each counted once", () => {
  const a = new Set([{ x: 1 }, { x: 1 }]);
  const b = new Set([{ x: 1 }, { x: 2 }]);
  assert.equal(same(a, b), false);
  assert.equal(same(b, a), false);
  assert.equal(same(a, new Set([{ x: 1 }])), true);
  assert.equal(same(new Map([["x", 1]]), { x: 1 }), true);
  // A Map with keys that are not strings is no map of the model, and is the same as itself alone.
  const keyed = new Map<unknown, unknown>([[{ id: 1 }, "x"], [{ id: 1 }, "x"]]);
  assert.equal(same(keyed, new Map<unknown, unknown>([[{ id: 1 }, "x"], [{ id: 2 }, "y"]])), false);
  assert.equal(same(keyed, keyed), true);

  // Two values that share their parts are compared once for each pair of parts, whichever the
  // answer: twenty levels of sets, each holding the level below twice.
  let asked = 0;
  class Leaf {
    equals(other: unknown): boolean {
      asked += 1;
      return other === this;
    }
  }
  const shared = (leaf: Leaf) => {
    let value: unknown = leaf;
    for (let i = 0; i < 20; i += 1) {
      value = new Set([[value, 0], [value, 1]]);
    }
    return value;
  };
  assert.equal(same(shared(new Leaf()), shared(new Leaf())), false);
  assert.ok(asked <= 2, `asked ${asked} times`);
});

/** How many times `method` of `prototype` runs while `run` does. */
function callsOf(prototype: object, method: string, run: () => void): number {
  const original = Object.getOwnPropertyDescriptor(prototype, method) as PropertyDescriptor;
  let calls = 0;
  Object.defineProperty(prototype, method, {
    ...original,
    value(this: unknown, ...args: unknown[]) {
      calls += 1;
      return (original.value as Function).apply(this, args);
    },
  });
  try {
    run();
  } finally {
    Object.defineProperty(prototype, method, original);
  }
  return calls;
}

// A value with a key is found by its key, so a set of scalars, given where a decoder is made or
// read from its input, is never compared pair by pair; 300 values is enough to show a pairwise scan,
// which runs tens of thousands of comparisons for them.
const SCALARS = Array.from({ length: 300 }, (_, i) => i);
const comparisonsIn = (run: () => void): number => callsOf(Comparison.prototype, "same", run);

test("tells the values oneOf allows apart, and finds one, by its key", () => {
  const names = SCALARS.map(String);
  assert.equal(comparisonsIn(() => string().oneOf(names)), 0, "the allowed strings were compared pair by pair");
  let ints = int();
  assert.equal(comparisonsIn(() => {
    ints = int().oneOf(SCALARS);
  }), 0, "the allowed ints were compared pair by pair");
  assert.equal(comparisonsIn(() => {
    for (const each of SCALARS) {
      assert.equal(ints.decode(each).issues, undefined);
    }
  }), 0, "an int was looked for among the allowed ones by comparison");
  assert.deepEqual(ints.decode(-1).issues?.list[0]?.meta.allowed, SCALARS);

  // -0 and +0 are two values, every NaN one.
  assert.doesNotThrow(() => float().oneOf([0, -0]));
  assert.throws(() => float().oneOf([Number.NaN, Number.NaN]), { name: "RangeError", message: /allowed twice/ });
  assert.throws(() => long().oneOf([1n, 2n, 1n]), { name: "RangeError", message: /allowed twice/ });
  assert.equal(float().oneOf([0]).decode(-0).issues?.list[0]?.code, "not_allowed");
});

test("looks for the elements containsAll requires by their keys, and says which are missing as it was given them", () => {
  const all = list(int()).containsAll(SCALARS);
  const reversed = [...SCALARS].reverse();
  assert.equal(comparisonsIn(() => assert.equal(all.decode(reversed).issues, undefined)), 0, "the list was compared with each required element");
  const some = list(int()).containsAll([3, 1, 3, 2]);
  assert.deepEqual(some.decode([2]).issues?.list[0]?.meta, { expected: [3, 1, 3, 2], missing: [3, 1, 3] });
  const missing = list(float()).containsAll([0, -0]).decode([0]).issues?.list[0]?.meta.missing as readonly Float[];
  assert.ok(missing.length === 1 && Object.is(missing[0]?.value, -0));
});

test("finds a temporal value and a JSON number by its key, which holds every part sameness reads", () => {
  const dates = SCALARS.map((i) => `${2000 + i}-01-01`);
  const read = list(string().date());
  const required = dates.map((text) => LocalDate.parse(text) as LocalDate);
  const all = read.containsAll(required);
  assert.equal(comparisonsIn(() => assert.equal(all.decode([...dates].reverse()).issues, undefined)), 0, "the dates were compared with each required one");
  assert.equal(comparisonsIn(() => assert.equal(read.unique().decode(dates).issues, undefined)), 0, "the dates were compared pair by pair");
  assert.equal(comparisonsIn(() => assert.equal(read.toSet().decode(dates).value?.size, SCALARS.length)), 0, "the set of dates was made pair by pair");
  const numbers = parse(`[${SCALARS.join(",")}]`) as unknown[];
  const anything = list(decoder((input) => ok(input)));
  assert.equal(comparisonsIn(() => assert.equal(anything.unique().decode(numbers).issues, undefined)), 0, "the JSON numbers were compared pair by pair");

  // Two offset date-times at one instant and different offsets are different values; a date and the
  // date-time at its midnight are of different kinds; times a nanosecond apart differ.
  const made = () => [
    OffsetDateTime.parse("2024-01-01T09:00Z"),
    OffsetDateTime.parse("2024-01-01T10:00+01:00"),
    LocalDate.parse("2024-01-01"),
    LocalDateTime.parse("2024-01-01T00:00"),
    LocalTime.parse("10:00:00.000000001"),
    LocalTime.parse("10:00:00.000000002"),
    Instant.parse("2024-01-01T09:00:00Z"),
  ];
  assert.equal(ValueSet.of(made()).size, 7);
  assert.equal(ValueSet.of([...made(), ...made()]).size, 7);
  const offsets = list(string().offsetDateTime()).unique();
  assert.equal(offsets.decode(["2024-01-01T09:00Z", "2024-01-01T10:00+01:00"]).issues, undefined);
  assert.equal(offsets.decode(["2024-01-01T09:00Z", "2024-01-01T09:00+00:00"]).issues?.list[0]?.code, "duplicate_element");
  assert.equal(anything.unique().decode(parse("[1.5, 1.50]")).issues, undefined);
  assert.equal(anything.unique().decode(parse("[1.5, 1.5]")).issues?.list[0]?.code, "duplicate_element");
});

test("finds a list, set, map or record of the model by a key made of its parts' keys", () => {
  const lists = SCALARS.map((i) => [i, i + 1]);
  assert.equal(comparisonsIn(() => assert.equal(list(list(int())).unique().decode(lists).issues, undefined)), 0, "the lists were compared pair by pair");
  const records = parse(JSON.stringify(SCALARS.map((i) => ({ a: i, b: [String(i)] })))) as unknown[];
  const anything = list(decoder((input) => ok(input)));
  assert.equal(comparisonsIn(() => assert.equal(anything.toSet().decode(records).value?.size, SCALARS.length)), 0, "the records were compared pair by pair");
  const required = list(list(int())).containsAll(lists);
  assert.equal(comparisonsIn(() => assert.equal(required.decode([...lists].reverse()).issues, undefined)), 0, "the lists were compared with each required one");

  // A list's order is part of it, a set's and a record's is not; a map is the record of its members.
  assert.equal(ValueSet.of([[1, 2], [2, 1]]).size, 2);
  assert.equal(ValueSet.of([new Set([1, 2]), new Set([2, 1])]).size, 1);
  assert.equal(ValueSet.of([{ a: 1, b: 2 }, { b: 2, a: 1 }, new Map([["b", 2], ["a", 1]])]).size, 1);
  // -0 and +0 are two values within a structure too, and every NaN one.
  assert.equal(ValueSet.of([[0], [-0], [Number.NaN], [0 / 0]]).size, 3);
  assert.equal(ValueSet.of([{ x: new Set([Number.NaN]) }, { x: new Set([0 / 0]) }]).size, 1);
  // No two different structures share a key, however their parts are written.
  assert.equal(ValueSet.of([["a,b"], ["a", "b"], ["1:a"], [["a"]], new Set(["a"]), { a: "a" }, ["a"], "a"]).size, 8);
  assert.equal(ValueSet.of([{ "a": "b", "c": "d" }, { "a": "bc", "": "d" }, { "a|": "b" }]).size, 3);
  // A list holding a value outside the model has no key, and is compared as same compares it.
  class Id {
    readonly id: number;
    constructor(id: number) {
      this.id = id;
    }
    equals(other: unknown): boolean {
      return other instanceof Id && other.id === this.id;
    }
  }
  let asked = 0;
  const outside = comparisonsIn(() => {
    asked = ValueSet.of([[new Id(1)], [new Id(1)], [new Id(2)], [1]]).size;
  });
  assert.equal(asked, 3);
  assert.ok(outside > 0);
  const cyclic: unknown[] = [1];
  cyclic.push(cyclic);
  assert.equal(ValueSet.of([cyclic, [1, [1]], cyclic]).size, 2);
});

test("tells the members of two sets apart by their keys when it compares the sets", () => {
  // A comparison of two sets reads what they hold, and makes a set of each: the time it takes is
  // that of making a set, not of comparing each member of one with each of the other.
  const n = 2000;
  const given = Array.from({ length: n }, (_, i) => i);
  const a = new Set(given);
  const b = new Set([...given].reverse());
  const fastest = (run: () => void): number => {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 5; i += 1) {
      const started = performance.now();
      run();
      best = Math.min(best, performance.now() - started);
    }
    return best;
  };
  const making = fastest(() => ValueSet.of(given));
  const comparing = fastest(() => assert.equal(same(a, b), true));
  assert.ok(comparing < 20 * making, `comparing took ${comparing} ms, making one set ${making} ms`);
  assert.equal(same(ValueSet.of([0]), ValueSet.of([-0])), false);
  assert.equal(same(new Set([Number.NaN, 1]), new Set([1, 0 / 0])), true);
});

test("reports a member unknown once however many strict decoders it is nested in, finding what was reported by its path", () => {
  const input = { a: 0, ...Object.fromEntries(SCALARS.map((i) => [`m${i}`, i])) };
  const nested = strict(strict(object(field("a", int())), ["a"]), ["a"]);
  let issues: readonly Issue[] = [];
  const asked = callsOf(Path.prototype, "equals", () => {
    issues = nested.decode(input).issues?.list ?? [];
  });
  assert.equal(asked, 0, "each member was looked for among the issues by comparing paths");
  assert.equal(issues.length, SCALARS.length);
  assert.deepEqual(issues.map((issue) => issue.path.toString()), SCALARS.map((i) => `/m${i}`));
});

test("compares a value that holds itself or nests without bound as itself alone, and still reports it", () => {
  const value: Record<string, unknown> = {};
  value.self = value;
  const twin: Record<string, unknown> = {};
  twin.self = twin;
  assert.equal(same(value, twin), false);
  assert.equal(same(value, value), true);
  // A value that holds one that holds itself holds it without end too.
  assert.equal(same({ a: value }, { a: value }), false);
  // A value nested past the bound is outside the model as well.
  const deep = nested(1001);
  assert.equal(same(deep, nested(1001)), false);
  assert.equal(same(deep, deep), true);

  const repeated = list(int().map(() => value)).unique().decode([1, 2]);
  assert.equal(repeated.issues?.list[0]?.code, "duplicate_element");
  // A value that holds itself is named whole, wherever it is reached.
  assert.equal(repeated.issues?.list[0]?.message(), "must not contain duplicates: [Object]");
  assert.equal(list(int().map(() => ({ ...value }))).unique().decode([1, 2]).issues, undefined);
});

test("asks the program what its own values mean, and only that", () => {
  let asked = 0;
  class Money {
    readonly #cents: bigint;
    constructor(cents: bigint) {
      this.#cents = cents;
    }
    equals(other: unknown): boolean {
      asked += 1;
      return other instanceof Money && other.#cents === this.#cents;
    }
    toString(): string {
      return never();
    }
  }
  const prices = list(int().map((n) => new Money(BigInt(n)))).unique();
  const read = prices.decode([1, 2, 1]);
  assert.ok(asked > 0);
  assert.equal(read.issues?.list[0]?.message(), "must not contain duplicates: [Money]");
  // A class that keeps its state in private fields and says nothing of what its values mean has
  // each the same as itself alone, however its fields differ.
  class Identifier {
    readonly #id: number;
    constructor(id: number) {
      this.#id = id;
    }
  }
  assert.equal(same(new Identifier(1), new Identifier(2)), false);
  // A getter named equals is no method of the program's to ask, and is not run.
  class Posing {
    get equals(): never {
      return never();
    }
  }
  assert.equal(same(new Posing(), new Posing()), false);

  // An equals is the program's code, which may make lists of its own and change them: a same it
  // asks is a comparison of its own, which answers for them as they are when it is asked. A list
  // changed after it was compared is compared as it is now, one made to hold itself as itself alone.
  class Scratch {
    equals(): boolean {
      const mine: unknown[] = [1];
      const other: unknown[] = [1];
      const before = same(mine, other);
      mine.push(2);
      const longer = same(mine, other);
      const held: unknown[] = [2];
      const again: unknown[] = [2];
      same(held, again);
      held[0] = held;
      again[0] = again;
      return before && !longer && !same(held, again);
    }
  }
  assert.equal(same(new Scratch(), new Scratch()), true);
});

test("reads a value of the library's only where its own constructor made it, and runs none of the program's code", () => {
  const fake = Object.create(Decimal.prototype) as Decimal;
  Object.defineProperty(fake, "toString", { value: never });
  assert.equal(messageForm(fake), "<Decimal>");
  assert.throws(() => new Issue("custom", { meta: { fake } }), TypeError);
  assert.throws(() => decimal().min(fake), TypeError);
  assert.throws(() => decimal().decode(fake), TypeError);
  // What is recorded is which class's constructor made it, not its prototype, which the caller of
  // a constructor chooses: a decimal made with the prototype of Issues is neither.
  const posing = Reflect.construct(Decimal, [1n, 0], Issues) as unknown;
  assert.equal(messageForm(posing), "<Issues>");
  assert.throws(() => new Issue("custom", { meta: { posing } }), TypeError);

  // What the library made is frozen, so nothing can be put on it in place of its methods.
  const values = ValueSet.of([1, 2]);
  assert.throws(() => Object.defineProperty(values, "values", { value: never }), TypeError);
  assert.throws(() => Object.defineProperty(Path.of("a"), "toString", { value: never }), TypeError);
  assert.equal(messageForm(values), "[1, 2]");

  // An issue of a class that extends Issue is held, inside another issue, as what it says.
  class Loud extends Issue {
    override message(): string {
      return never();
    }
  }
  const loud = new Loud("required", { path: ["a"] });
  const nested = new Issue("one_of_failed", { meta: { candidates: [{ candidate: 0, issues: new Issues([loud]) }] } });
  assert.match(JSON.stringify(nested), /"candidates":\[\{"candidate":0,"issues":\[\{"path":"\/a","code":"required"/);
  assert.equal(nested.message(Messages.english.withOverrides({ one_of_failed: "{candidates}" })), "[{candidate: 0, issues: [/a required]}]");

  // A decoder that hands over such issues gives one_of_failed all the same.
  const loudly = decoder(() => failed(new Loud("custom")));
  assert.match(JSON.stringify(oneOf(loudly).decode(1).issues), /"code":"one_of_failed"/);
});

test("reads what a decoder is configured with once, where it is made", () => {
  const variants = { a: int() } as Record<string, ReturnType<typeof int>>;
  const chosen = discriminate("kind", variants);
  variants["\ud800"] = int();
  variants.b = int();
  const unknown = chosen.decode({ kind: "b" });
  assert.deepEqual(unknown.issues?.list[0]?.meta.allowed, ["a"]);

  const allowed = ["a"];
  const strings = string().oneOf(allowed);
  allowed.push("b");
  assert.deepEqual(strings.decode("b").issues?.list[0]?.meta.allowed, ["a"]);

  const required = [{ id: 1 }];
  const including = list(decoder((input) => ok(input))).containsAll(required);
  (required[0] as { id: number }).id = 2;
  required.push({ id: 3 });
  assert.equal(including.decode([{ id: 1 }]).issues, undefined);
  assert.deepEqual(including.decode([]).issues?.list[0]?.meta.missing, [{ id: 1 }]);

  const property = encode.property("name", (s: string) => s, encode.string());
  const writer = encode.object(property);
  (property as { name: string }).name = "\ud800";
  assert.deepEqual(writer.encode("x"), { name: "x" });

  assert.throws(() => string().date().before(Object.create(LocalDate.prototype) as LocalDate), TypeError);
});

/** How many levels a JSON text nests, read from its text. */
function nesting(json: string): number {
  let depth = 0;
  let most = 0;
  let quoted = false;
  for (let i = 0; i < json.length; i += 1) {
    const c = json[i];
    if (quoted) {
      if (c === "\\") {
        i += 1;
      } else if (c === '"') {
        quoted = false;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === "[" || c === "{") {
      depth += 1;
      most = Math.max(most, depth);
    } else if (c === "]" || c === "}") {
      depth -= 1;
    }
  }
  return most;
}

/** `levels` lists, each holding the next, around `inside`. */
function nested(levels: number, inside: unknown = 0): unknown {
  let value: unknown = inside;
  for (let i = 0; i < levels; i += 1) {
    value = [value];
  }
  return value;
}

/** How many levels of `said`, what a decoder said of `input`, are said rather than `input` as it is. */
function saidLevels(said: unknown, input: unknown): number {
  let levels = 0;
  for (let s = said, i = input; Array.isArray(s) && s !== i && s.length > 0; s = s[0], i = (i as unknown[])[0]) {
    levels += 1;
  }
  return levels;
}

test("keeps the JSON of every issue within the bound, whatever it is made of", () => {
  // Metadata made of the metadata of issues made already, each held and not read again.
  let meta: Readonly<Record<string, unknown>> = {};
  let made = 0;
  assert.throws(() => {
    for (; made < 20_000; made += 1) {
      meta = new Issue("custom", { meta: { previous: meta } }).meta;
    }
  }, { name: "TypeError", message: /1000 levels/ });
  assert.ok(made < 1000);
  assert.ok(nesting(JSON.stringify(new Issue("custom", { meta }))) <= 1001);

  // A value that holds one value in many places is read once, and its JSON writes it at each.
  let shared: unknown = { leaf: 1 };
  for (let i = 0; i < 40; i += 1) {
    shared = { left: shared, right: shared };
  }
  assert.throws(() => new Issue("custom", { meta: { shared } }), { name: "TypeError", message: /1000000 values/ });
  let composed: Readonly<Record<string, unknown>> = {};
  assert.throws(() => {
    for (let i = 0; i < 40; i += 1) {
      composed = new Issue("custom", { meta: { left: composed, right: composed } }).meta;
    }
  }, { name: "TypeError", message: /1000000 values/ });

  // What a decoder makes of an input is held within the bound, and never thrown: the candidates of
  // a one_of_failed nested in the candidates of another, as deep as the input.
  const tree: Decoder<unknown> = oneOf(int(), list(decoder((input, path) => tree.decodeAt(input, path))));
  // About five levels of JSON for each level of input: 200 go past the bound, and the top is kept.
  const read = tree.decode(nested(200, "leaf"));
  const json = JSON.stringify(read.issues);
  assert.ok(json.startsWith('[{"path":"","code":"one_of_failed"'));
  assert.ok(nesting(json) <= 1002);
  assert.match(json, /"(Array|Issues)"/);
  // Described, the value is held whole where it fits and named where it would take its holder past
  // the bound of values.
  const described = list(decoder(() => ok(shared))).unique().decode([1, 2]);
  let held = (described.issues?.list[0]?.meta.duplicates as unknown[])[0] as Record<string, unknown>;
  while (typeof held.right === "object") {
    held = held.left as Record<string, unknown>;
  }
  assert.equal(held.right, "Object");

  // Issues read whole, as one value, are held within the bound too: an issue at the bound nested
  // in a list of issues goes past it, and is cut.
  const atTheBound = new Issues([new Issue("custom", { meta: { v: nested(999) } })]);
  const issuesHeld = decoder(() => ok(atTheBound)).metaValue(atTheBound);
  assert.doesNotThrow(() => new Issue("custom", { meta: { v: issuesHeld } }));

  // A float JSON cannot carry as a number is written as an object of its tag, a level deeper.
  assert.doesNotThrow(() => new Issue("custom", { meta: { v: nested(999, 0) } }));
  assert.throws(() => new Issue("custom", { meta: { v: nested(999, Number.NaN) } }), { name: "TypeError", message: /1000 levels/ });

  // A value past the bound of values is named whole, whatever order its parts are in: two parts
  // that each fit and together do not. An issue's metadata stays a record, its parts named.
  let half: unknown = 0;
  for (let i = 0; i < 18; i += 1) {
    half = [half, half];
  }
  const describe = (value: unknown) => decoder(() => ok(value)).metaValue(value);
  assert.equal(describe([half, [half]]), "Array");
  assert.equal(describe([[half], half]), "Array");
  const missing = list(decoder(() => ok(half))).containsAll([half]).decode([]);
  assert.deepEqual(missing.issues?.list[0]?.meta, { expected: "Array", missing: "Array" });
});

test("describes a value by what it is, wherever its parts are reached and in whatever order", () => {
  const describe = (value: unknown) => decoder(() => ok(value)).metaValue(value) as Record<string, unknown>;
  // The same part, held near the top and deeper down, read in either order.
  const deep = nested(998);
  for (const value of [{ near: deep, far: { down: deep } }, { far: { down: deep }, near: deep }]) {
    const held = describe(value);
    assert.ok(Array.isArray(held.near));
    assert.equal((held.far as Record<string, unknown>).down, held.near);
  }
  const deeper = nested(999);
  assert.deepEqual(describe({ near: deeper, far: { down: deeper } }), describe({ far: { down: deeper }, near: deeper }));
  // A value past the bound keeps its top, and what nests below half the bound is named.
  assert.equal(JSON.stringify(describe({ part: nested(1001) }).part), `${"[".repeat(499)}"Array"${"]".repeat(499)}`);
  // A float JSON writes as an object of its tag is named where that object would go past the cut,
  // though it is no object in JavaScript.
  for (const float of [Number.NaN, -0, Infinity, -Infinity]) {
    const held = describe({ deep: nested(1001), boundary: nested(499, float) });
    assert.equal(JSON.stringify(held.boundary), JSON.stringify(nested(499, "number")));
  }

  // A value that holds itself is named, and so is each value with it in a cycle, from wherever it
  // is reached; what holds the cycle is held.
  const a: Record<string, unknown> = { name: "a" };
  const b: Record<string, unknown> = { name: "b", a };
  a.b = b;
  assert.deepEqual(describe({ first: a, second: b, outside: { a } }), { first: "Object", second: "Object", outside: { a: "Object" } });
  assert.deepEqual(describe({ second: b, first: a }), { second: "Object", first: "Object" });

  // A set of members named alike is held as a list, since two members named alike are two.
  class Product {
    readonly id: number;
    constructor(id: number) {
      this.id = id;
    }
  }
  const products = new Set([new Product(1), new Product(2)]);
  assert.deepEqual(describe({ products }).products, ["Product", "Product"]);
  assert.ok(describe({ set: new Set([1, 2]) }).set instanceof ValueSet);
});

test("compares with a value as it was when the decoder was made, and hands Decoder.metaValue the value itself", () => {
  // A decoder whose values are maps, and which says one in an issue through what a map offers.
  const asked: unknown[] = [];
  class Entries extends Decoder<Map<string, number>> {
    decodeAt(input: unknown): Result<Map<string, number>> {
      return ok(new Map(Object.entries(input as Record<string, number>)));
    }
    override metaValue(value: Map<string, number>): unknown {
      asked.push(value);
      return Object.fromEntries(value.entries());
    }
  }
  const required = new Map([["a", 1]]);
  const listing = list(new Entries()).contains(required);
  required.set("a", 2);
  assert.ok(asked.every((value) => value instanceof Map));
  assert.equal(listing.decode([{ a: 1 }]).issues, undefined);
  assert.deepEqual(listing.decode([{ a: 2 }]).issues?.list[0]?.meta.expected, { a: 1 });

  // A record holding a value of the program's: the record is fixed, and the value is the
  // program's, compared by its equals.
  class ProductId {
    readonly value: number;
    constructor(value: number) {
      this.value = value;
    }
    equals(other: unknown): boolean {
      return other instanceof ProductId && this.value === other.value;
    }
  }
  const line = { id: new ProductId(1), quantity: 1 };
  const order = list(decoder((input) => ok(input))).contains(line);
  line.quantity = 2;
  assert.equal(order.decode([{ id: new ProductId(1), quantity: 1 }]).issues, undefined);
  assert.equal(order.decode([{ id: new ProductId(1), quantity: 2 }]).issues?.list[0]?.code, "missing_element");
});

test("compares a fixed value as the value it was fixed from", () => {
  // One pair for each way a value is fixed: a list, a set with members alike, a Map as a record, a
  // value of the program's kept, and values outside the model kept as themselves.
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  const hole: unknown[] = [];
  hole[1] = 1;
  const keyed = new Map<unknown, unknown>([[{}, 1]]);
  const pairs: [unknown, unknown][] = [
    [[1, [2]], [1, [2]]],
    [new Set([{ x: 1 }, { x: 1 }]), new Set([{ x: 1 }])],
    [new Map([["x", { y: 1 }]]), { x: { y: 1 } }],
    [{ at: LocalDate.parse("2026-12-07") }, { at: LocalDate.parse("2026-12-07") }],
    [cycle, { self: cycle }],
    [hole, [undefined, 1]],
    [keyed, new Map<unknown, unknown>([[{}, 1]])],
  ];
  for (const [a, b] of pairs) {
    const fixed = comparand(a);
    assert.equal(same(fixed, a), true);
    assert.equal(same(fixed, b), same(a, b));
    assert.equal(same(b, fixed), same(b, a));
  }

  // A value held in many places is fixed once: forty levels of one list held twice.
  let doubled: unknown = 0;
  for (let i = 0; i < 40; i += 1) {
    doubled = [doubled, doubled];
  }
  assert.equal(same(comparand(doubled), doubled), true);

  // How a value is compared is fixed with it: a list outside the model for holding itself is
  // compared as itself alone after it no longer does.
  const selfHeld: unknown[] = [];
  selfHeld.push(selfHeld);
  const containing = list(decoder((input) => ok(input))).contains(selfHeld);
  selfHeld.length = 0;
  assert.equal(containing.decode([[]]).issues?.list[0]?.code, "missing_element");
  assert.equal(containing.decode([selfHeld]).issues, undefined);

  // What a comparison decides of a value does not depend on what it compared before.
  const empty = new Array(1);
  const a = nested(1000, empty);
  const b = nested(1000, empty);
  const warm = new Comparison();
  warm.same(empty, []);
  assert.equal(warm.same(a, b), same(a, b));
  // A run reads each value once, as it is when the run is first given it, and compares that; a
  // new run reads it anew.
  const left = { x: 1 };
  const right = { x: 2 };
  assert.equal(warm.same(left, right), false);
  right.x = 1;
  assert.equal(warm.same(left, right), false);
  assert.equal(same(left, right), true);
  // An iterator is the program's code: ValueSet.of reads it to its end before it compares.
  const first = { x: 1 };
  function* changing(): Generator<{ x: number }> {
    yield first;
    yield { x: 2 };
    first.x = 2;
  }
  assert.equal(ValueSet.of(changing()).size, 1);
});

test("makes a value of the library's only through what checks it, and compares one it did not make as itself alone", () => {
  assert.throws(() => Reflect.construct(Path, [Path.ROOT, "\ud800"]), TypeError);
  assert.throws(() => Reflect.construct(ValueSet, [[1], new Set()]), TypeError);
  assert.throws(() => Reflect.construct(Messages, [new Map(), undefined]), TypeError);
  const AnyPath = Path as unknown as new () => Path;
  class Elsewhere extends AnyPath {}
  assert.throws(() => new Elsewhere(), TypeError);

  const a = Object.create(ValueSet.prototype) as ValueSet<unknown>;
  const b = Object.create(ValueSet.prototype) as ValueSet<unknown>;
  assert.equal(same(a, b), false);
  assert.equal(same(a, a), true);
  assert.throws(() => a.equals(b), TypeError);
  assert.equal(same(Path.of("a"), Path.of("a")), true);
  assert.equal(same(Path.of("a"), 1), false);
  assert.equal(same(Path.of("a"), Object.create(Path.prototype)), false);

  // A Map and a Set are what JavaScript holds as one, not what has their prototype.
  const map = Object.create(Map.prototype) as Map<unknown, unknown>;
  const set = Object.create(Set.prototype) as Set<unknown>;
  assert.equal(messageForm(map), "<Map>");
  assert.equal(messageForm(set), "<Set>");
  assert.equal(same(map, set), false);
  assert.throws(() => new Issue("custom", { meta: { map } }), { name: "TypeError", message: /does not hold/ });
  assert.throws(() => string().decode(map), { name: "TypeError", message: /no value of the input model/ });
});

test("writes a message no further than it stops, however much the value holds", () => {
  const sparse: unknown[] = [];
  sparse.length = 2 ** 32 - 1;
  const started = performance.now();
  assert.match(messageForm(sparse), /^\[undefined, undefined, .*…\]$/);
  assert.match(messageForm(new Map(Array.from({ length: 1001 }, (_, i) => [i, i]))), /…\}$/);
  assert.ok(performance.now() - started < 1000);
  const required = new Issue("required");
  const many = new Issues(Array.from({ length: 1001 }, () => required));
  assert.match(messageForm(many), /, …\]$/);
});

test("names in an error what it was handed, without writing it as text", () => {
  const scale = { toString: never, valueOf: never };
  assert.throws(() => new Decimal(1n, scale as never), { name: "RangeError", message: /not an Object/ });
  assert.doesNotThrow(() => field("a", int()));
  // What reads a string refuses anything else before it asks it for anything.
  const posing = { toString: never, toJSON: never, startsWith: never, charCodeAt: never, [Symbol.toPrimitive]: never } as never;
  for (const read of [
    () => new JsonNumber(posing),
    () => Path.parse(posing),
    () => LocalDate.parse(posing),
    () => Decimal.parse(posing),
    () => int().decodeJson(posing),
    () => Messages.forLocale(posing),
    () => Messages.fromProperties(posing),
  ]) {
    assert.throws(read, { name: "TypeError", message: /is a string, not an Object/ });
  }
  assert.throws(() => float().min(posing), { name: "TypeError", message: /is a number, not an Object/ });
});

test("reads the arrays and options a program configures the library with by what they hold, running none of its code", () => {
  // An array whose methods are the program's is read by index, as it holds its elements.
  const posed = <T>(...values: T[]): T[] => {
    for (const name of ["map", "forEach", "filter", "slice", Symbol.iterator]) {
      Object.defineProperty(values, name, { value: never });
    }
    return values;
  };
  const issue = new Issue("custom", { path: ["a"] });
  assert.equal(string().oneOf(posed("a")).decode("a").issues, undefined);
  assert.equal(int().oneOf(posed(1)).decode(1).issues, undefined);
  assert.equal(long().oneOf(posed(1n)).decode(1).issues, undefined);
  assert.equal(float().oneOf(posed(1)).decode(1).issues, undefined);
  assert.equal(list(int()).containsAll(posed(1)).decode([1]).issues, undefined);
  assert.equal(enumOf(posed("A")).decode("a").issues, undefined);
  assert.equal(strict(object(field("a", int())), posed("a")).decode({ a: 1 }).issues, undefined);
  assert.equal(new Issues(posed(issue)).at(posed("a"))[0], issue);

  // An element, an option or a member that is a getter is code, not a value, and is refused.
  const getterAt0 = Object.defineProperty([0], 0, { get: never, enumerable: true }) as never;
  const getterAs = (name: string) => Object.defineProperty({}, name, { get: never, enumerable: true }) as never;
  for (const read of [
    () => string().oneOf(getterAt0),
    () => int().oneOf(getterAt0),
    () => list(int()).containsAll(getterAt0),
    () => enumOf(getterAt0),
    () => new Issues(getterAt0),
    () => new Issues([issue]).at(getterAt0),
    () => enumOf(["a"], getterAs("string")),
    () => literal("a", getterAs("message")),
    () => new Issue("custom", getterAs("meta")),
    () => Messages.english.withOverrides(getterAs("custom")),
    () => encode.object(getterAs("name")),
  ]) {
    assert.throws(read, TypeError);
  }
  // What is no array is refused before its length or iterator is asked for.
  const arrayLike = Object.defineProperty({}, "length", { get: never }) as never;
  for (const read of [() => new Issues(arrayLike), () => list(int()).containsAll(arrayLike), () => strict(int(), arrayLike)]) {
    assert.throws(read, { name: "TypeError", message: /is an array, not an Object/ });
  }

  // A function, a decoder, an encoder, a resolver, a path, an issue or a decimal is refused where
  // it is given unless it is one, before anything of it is read: what is read of this object runs
  // never, which throws no TypeError.
  const unread = Object.create(new Proxy({}, { get: never, has: never })) as never;
  const methodAsGetter = (name: string) =>
    Object.defineProperty({ decodeAt: never, metaValue: never, encode: never, resolve: never }, name, { get: never }) as never;
  for (const read of [
    () => decoder(unread),
    () => int().map(unread),
    () => int().flatMap(unread),
    () => int().refine(unread, issue),
    () => int().refine(() => true, unread),
    () => int().recoverWith(unread),
    () => lazy(unread),
    () => lazy(() => unread).decode(1),
    () => list(unread),
    () => list(methodAsGetter("decodeAt")),
    () => field("a", unread),
    () => oneOf(int(), unread),
    () => object(unread),
    () => encode.property("a", unread, encode.string()),
    () => encode.property("a", (value: string) => value, unread),
    () => encode.property("a", (value: string) => value, methodAsGetter("encode")),
    () => Messages.english.withFallback(unread),
    () => new Issue("custom").message(unread),
    () => new Issue("custom").message(methodAsGetter("resolve")),
    () => Messages.english.resolve(unread),
    () => issueWire(unread),
    () => int().decodeAt(1, unread),
    () => field("a", int()).readAt({ a: 1 }, unread),
    () => issue.under(unread),
    () => new Issues([issue]).under(unread),
    () => Decimal.of(unread),
    () => Decimal.of(1).compare(unread),
    () => Decimal.of(1).isMultipleOf(unread),
  ]) {
    assert.throws(read, TypeError);
  }
  assert.equal(Decimal.of(1).equals(unread), false);

  // A function of the program's is called as the language calls one: its call, apply and bind are
  // its own to hold as anything, and none is read.
  const armed = <F extends object>(f: F): F => {
    for (const name of ["call", "apply", "bind"]) {
      Object.defineProperty(f, name, { get: never });
    }
    return f;
  };
  class Custom extends Decoder<number> {
    decodeAt(input: unknown): Result<number> {
      return typeof input === "number" ? ok(input) : failed(new Issue("custom"));
    }
    metaValue(value: number): unknown {
      return value;
    }
  }
  armed(Custom.prototype.decodeAt);
  armed(Custom.prototype.metaValue);
  assert.equal(list(new Custom()).contains(1).decode([]).issues?.list[0]?.message(), "must contain 1");
  class Kept extends ListDecoder<number> {
    override metaValue(value: number[]): unknown {
      return super.metaValue(value);
    }
  }
  armed(Kept.prototype.metaValue);
  assert.deepEqual(new Kept((input) => ok(input as number[]), int()).metaValue([1]), [1]);
  const own = { readAt: armed((input: unknown) => ok(input)), metaValue: armed((value: unknown) => value) };
  assert.deepEqual(object(own as unknown as Field<unknown>).decode(1).value, [1]);
  const made = new Field("a", armed((input: unknown) => ok(input)), armed((value: unknown) => value));
  assert.equal(list(object(made)).contains([1]).decode([]).issues?.list[0]?.message(), "must contain [1]");
  class Equal {
    equals(other: unknown): boolean {
      return other instanceof Equal;
    }
  }
  armed(Equal.prototype.equals);
  assert.equal(same(new Equal(), new Equal()), true);
  const encoder = { encode: armed((value: number) => String(value)) };
  assert.deepEqual(encode.object(encode.property("a", armed((v: { a: number }) => v.a), encoder)).encode({ a: 1 }), { a: "1" });
  assert.equal(new Issue("custom").message({ resolve: armed(() => "said") }), "said");
  assert.equal(Messages.english.withFallback(armed(() => "fallen")).resolve(new Issue("unheard")), "fallen");
  const functions = int().map(armed((n: number) => n)).flatMap(armed((n: number) => ok(n))).refine(armed(() => true), armed(() => new Issue("custom")));
  assert.equal(lazy(armed(() => functions)).decode(1).value, 1);
  assert.equal(recoverWith(decoder(armed(() => failed(new Issue("custom")))), armed(() => 0)).decode(1).value, 0);
});

test("says the value a list decoder gave as its check reads it, each part once", () => {
  // A list whose map is the program's is said, as it is compared, by its elements.
  const inner = Object.defineProperty([1], "map", { value: never });
  const lists = list(list(int())).contains(inner);
  assert.equal(lists.decode([[1]]).issues, undefined);
  assert.deepEqual(lists.decode([]).issues?.list[0]?.meta.expected, [1]);
  // A list with a getter is given as it is, and the issue names the getter in its place.
  const withGetter = Object.defineProperty([1], 0, { get: never, enumerable: true });
  assert.deepEqual(list(list(int())).contains(withGetter).decode([]).issues?.list[0]?.meta.expected, ["getter"]);
  // Each element is said by its decoder, a float32 as a float32, below a list and a nullable alike.
  const [said] = list(list(float()).nullable()).contains([0.1]).decode([]).issues?.list[0]?.meta.expected as Float[];
  assert.equal(said?.width, 32);
  // A list decoder of the program's class says its values as its class says them.
  class Counted extends ListDecoder<number> {
    override metaValue(value: number[]): unknown {
      return value.length;
    }
  }
  const counted = new Counted((input) => ok(input as number[]), int());
  assert.equal(list(counted).contains([1, 2]).decode([]).issues?.list[0]?.meta.expected, 2);
  // One that says them with what this class says, through super, alone, held and held nullable.
  class Itemized extends ListDecoder<number> {
    override metaValue(value: number[]): unknown {
      return { items: super.metaValue(value) };
    }
  }
  const itemized = new Itemized((input) => ok(input as number[]), int());
  assert.deepEqual(itemized.metaValue([1, 2]), { items: [1, 2] });
  assert.deepEqual(list(itemized).contains([1, 2]).decode([]).issues?.list[0]?.meta.expected, { items: [1, 2] });
  assert.deepEqual(list(itemized.nullable()).contains([1]).decode([]).issues?.list[0]?.meta.expected, { items: [1] });
  // Through a lazy decoder, super stays within the saying, and so within its bound of depth.
  class Through extends ListDecoder<unknown> {
    override metaValue(value: unknown[]): unknown {
      return super.metaValue(value);
    }
  }
  const through: Through = new Through((input) => ok(input as unknown[]), lazy(() => through));
  assert.ok(Array.isArray(through.metaValue(nested(5000, []) as unknown[])));
  // A check keeps the class, and so how the class says its values.
  assert.deepEqual(itemized.minSize(0).metaValue([1]), { items: [1] });

  // Every decoder whose values hold what another gave says them as that one does: a float32 is
  // said as the float it is wherever a map, an object's fields, a set, a refinement or a strict
  // object holds it.
  const x = Math.fround(0.1);
  const expected = (holder: Decoder<unknown>, value: unknown) =>
    list(holder).contains(value).decode([]).issues?.list[0]?.message();
  assert.equal(expected(dict(float()).minSize(0), new Map([["a", x]])), "must contain {a: 0.1}");
  assert.equal(
    expected(object(field("a", float()), optionalNullableField("b", float())).strict(), [x, presentWith(x)]),
    "must contain [0.1, {state: present, value: 0.1}]",
  );
  assert.equal(expected(object(flat(object(field("c", float())))), [[x]]), "must contain [[0.1]]");
  assert.equal(expected(list(float()).toSet(), ValueSet.of([x])), "must contain [0.1]");
  assert.equal(expected(float().refine(() => true, new Issue("custom")), x), "must contain 0.1");

  // What the program's code is given of a saying is its own to change, whichever way it asks for
  // it: through super, from another decoder, in a field's says, in a lazy decoder's function and in
  // an equals. Each changes what it was given, and nothing else said within the saying changes.
  const one = [1];
  const ints = list(int());
  const changed = (said: unknown, item: unknown) => {
    (said as unknown[]).push(item);
    return said;
  };
  class Extended extends ListDecoder<number> {
    override metaValue(value: number[]): unknown {
      return changed(super.metaValue(value), 99);
    }
  }
  const extended = new Extended((input) => ok(input as number[]), int());
  assert.deepEqual(list(extended).metaValue([one, one]), [[1, 99], [1, 99]]);
  class Within extends ListDecoder<number[]> {
    override metaValue(value: number[][]): unknown {
      changed((super.metaValue(value) as unknown[])[0], 99);
      changed(ints.metaValue(one), 7);
      return super.metaValue(value);
    }
  }
  const within = new Within((input) => ok(input as number[][]), ints);
  assert.deepEqual(list(within).metaValue([[one], [one]]), [[[1]], [[1]]]);
  const own = new Field("a", (input: unknown) => ok(input as number[]), (value) => changed(ints.metaValue(value), 5));
  assert.deepEqual(object(field("b", ints), own).metaValue([one, one]), [[1], [1, 5]]);
  const making = lazy(() => (changed(ints.metaValue(one), 8), ints));
  assert.deepEqual(object(field("b", ints), field("c", making)).metaValue([one, one]), [[1], [1]]);
  class Compared {
    equals(): boolean {
      changed(ints.metaValue(one), 6);
      return false;
    }
  }
  const compared = { decodeAt: (input: unknown) => ok(input), metaValue: () => new Compared() } as unknown as Decoder<unknown>;
  const set = object(field("b", ints), field("c", list(compared).toSet()));
  assert.deepEqual((set.metaValue([one, ValueSet.of([1, 2])]) as unknown[])[0], [1]);
  // Whether a list of the program's has a hole is asked anew each time it is said within its code:
  // one filled after it was said with a hole, and one emptied after it was said whole.
  const floats = list(float());
  class Filled extends Chain<number> {
    override metaValue(value: number): unknown {
      const scratch = [value];
      delete scratch[0];
      floats.metaValue(scratch);
      scratch[0] = value;
      const filled = floats.metaValue(scratch) as Float[];
      delete scratch[0];
      return [filled, floats.metaValue(scratch)];
    }
  }
  const [[filled, emptied]] = list(new Filled(() => ok(0))).metaValue([Math.fround(0.1)]) as [[Float[], unknown[]]];
  assert.equal(filled[0]?.width, 32);
  assert.equal(0 in emptied, false);

  // A saying thrown out of, and caught by a class of the program's, leaves the rest of the saying
  // whole: the list holding a part 995 levels deep is cut 6 levels down, and said whole 1 level down.
  class Catching extends ListDecoder<unknown> {
    override metaValue(value: unknown[]): unknown {
      try {
        return super.metaValue(value);
      } catch {
        return "caught";
      }
    }
  }
  const catching: Catching = new Catching((input) => ok(input as unknown[]), lazy(() => catching));
  const throwing = new Proxy([], { ownKeys: never });
  const held = [nested(995, []), throwing];
  const caught = catching.metaValue([nested(5, held), held]) as unknown[][];
  assert.equal(caught[1]?.[1], "caught");
  assert.equal(saidLevels(caught[1]?.[0], held[0]), 995);

  // A list held in many places is asked once whether it has a hole: a proxy counts the asking.
  let asked = 0;
  const wide = new Proxy([1, 2], {
    ownKeys: (target) => {
      asked += 1;
      return Reflect.ownKeys(target);
    },
  });
  list(list(int())).metaValue([wide, wide, wide]);
  assert.equal(asked, 1);

  // A list said once is said so again wherever no lazy decoder below it stops, and afresh where
  // one does: the list 994 levels deep is said whole 3 levels down and cut 10 levels down, in
  // either order.
  const tree: ListDecoder<unknown> = list(lazy(() => tree));
  const deepShared = nested(994, []);
  const near = nested(2, deepShared);
  const far = nested(9, deepShared);
  for (const [sides, levels] of [
    [[near, far], [996, 1000]],
    [[far, near], [1000, 996]],
  ] as const) {
    const said = tree.metaValue([...sides]) as unknown[];
    assert.deepEqual(
      said.map((side, i) => saidLevels(side, sides[i])),
      levels,
    );
  }

  // A list held in 40 places one within another is said once for each level.
  let shared: unknown = 0;
  let decoding: Decoder<unknown> = int();
  for (let i = 0; i < 40; i += 1) {
    shared = [shared, shared];
    decoding = list(decoding);
  }
  assert.equal((list(decoding).contains(shared).decode([]).issues?.list[0]?.code), "missing_element");
});
