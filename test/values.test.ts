// What an issue holds once it is made, and how values are compared: the guarantees an issue's
// metadata and the value model's equality give, each against the ways a program can reach them.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Decimal,
  Float,
  Issue,
  Issues,
  LocalDate,
  Messages,
  Path,
  ValueSet,
  decimal,
  decoder,
  discriminate,
  encode,
  failed,
  field,
  int,
  list,
  messageForm,
  ok,
  oneOf,
  same,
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
  let deep: unknown = 0;
  for (let i = 0; i < 1100; i += 1) {
    deep = [deep];
  }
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
    cycle, other, holdsCycle, { self: cycle, q: 1 }, deep, deep, [twin, twin], [{ x: 1 }, { x: 1 }],
    Object.defineProperty({ x: 1 }, "y", { get: never, enumerable: true }),
    new Date(0), Object.defineProperty(new Date(0), Symbol.toStringTag, { value: "Object" }),
    () => 1, Symbol("s"),
  ];
}

test("compares by an equivalence: every value is itself, and every pair and chain agrees", () => {
  const values = corpus();
  const answers = values.map((a) => values.map((b) => same(a, b)));
  values.forEach((a, i) => {
    assert.equal(answers[i]?.[i], true, `reflexive at ${i}: ${messageForm(a)}`);
    values.forEach((_, j) => {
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

  const repeated = list(int().map(() => value)).unique().decode([1, 2]);
  assert.equal(repeated.issues?.list[0]?.code, "duplicate_element");
  assert.equal(repeated.issues?.list[0]?.message(), "must not contain duplicates: [{self: Object}]");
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
});

test("reads a value of the library's only where its own constructor made it, and runs none of the program's code", () => {
  const fake = Object.create(Decimal.prototype) as Decimal;
  Object.defineProperty(fake, "toString", { value: never });
  assert.equal(messageForm(fake), "<Decimal>");
  assert.throws(() => new Issue("custom", { meta: { fake } }), TypeError);
  assert.throws(() => decimal().min(fake), TypeError);
  assert.throws(() => decimal().decode(fake), TypeError);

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
  // Path's constructor is private in TypeScript only: plain JavaScript can extend it.
  const AnyPath = Path as unknown as new () => Path;
  class Elsewhere extends AnyPath {
    override toString(): string {
      return never();
    }
  }
  const loud = new Loud("required", { path: ["a"] });
  const nested = new Issue("one_of_failed", { meta: { candidates: [{ candidate: 0, issues: new Issues([loud]) }] } });
  assert.match(JSON.stringify(nested), /"candidates":\[\{"candidate":0,"issues":\[\{"path":"\/a","code":"required"/);
  assert.equal(nested.message(Messages.english.withOverrides({ one_of_failed: "{candidates}" })), "[{candidate: 0, issues: [/a required]}]");
  const placed = new Issue("required", { path: new Elsewhere() });
  assert.equal(JSON.stringify(placed).includes('"path":""'), true);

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

test("describes a value as deep as the bound in an issue that holds it a level further down", () => {
  let value: unknown = 0;
  for (let i = 0; i < 1000; i += 1) {
    value = [value];
  }
  const read = list(decoder(() => ok(0 as unknown))).contains(value).decode([]);
  assert.equal(read.issues?.list[0]?.code, "missing_element");
  assert.doesNotThrow(() => JSON.stringify(read.issues));
  const twice = list(decoder(() => ok(value))).unique().decode([1, 2]);
  assert.equal(twice.issues?.list[0]?.code, "duplicate_element");
});

test("writes a message no further than it stops, however much the value holds", () => {
  const sparse: unknown[] = [];
  sparse.length = 2 ** 32 - 1;
  const started = performance.now();
  assert.match(messageForm(sparse), /^\[undefined, undefined, .*…\]$/);
  assert.match(messageForm(new Map(Array.from({ length: 5000 }, (_, i) => [i, i]))), /…\}$/);
  assert.ok(performance.now() - started < 1000);
  const many = new Issues(Array.from({ length: 2000 }, () => new Issue("required")));
  assert.match(messageForm(many), /, …\]$/);
});

test("names in an error what it was handed, without writing it as text", () => {
  const scale = { toString: never, valueOf: never };
  assert.throws(() => new Decimal(1n, scale as never), { name: "RangeError", message: /not a Object/ });
  assert.doesNotThrow(() => field("a", int()));
});
