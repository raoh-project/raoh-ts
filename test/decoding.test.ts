// What the conformance suite does not reach: the values a TypeScript caller hands over, the types
// a decoder gives, and the API a caller writes against.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import {
  Chain,
  Decimal,
  type Decoder,
  Field,
  Float,
  INVALID_FORMAT_DEPTH,
  Instant,
  LocalDate,
  LocalDateTime,
  LocalTime,
  OffsetDateTime,
  Issue,
  Issues,
  JsonNumber,
  type ListDecoder,
  Messages,
  Path,
  ValueSet,
  decimal,
  dict,
  discriminate,
  double,
  enumOf,
  float,
  issueWire,
  lazy,
  oneOf,
  failed,
  field,
  int,
  list,
  literal,
  long,
  messageForm,
  object,
  ok,
  optionalField,
  parse,
  same,
  string,
  stringify,
  decoder,
} from "../src/index.ts";

import { escaped, pathText } from "../src/path.ts";

const CATALOG_JA_TEXT = "raoh.required=必須です";

test("reads what JSON.parse gives as it reads what parse gives, short of what JSON.parse loses", () => {
  const point = object(field("x", int()), field("y", long()), field("price", decimal()));
  const given = point.decode(JSON.parse('{"x": 1, "y": 9007199254740993, "price": 1.50}'));
  const kept = point.decode(parse('{"x": 1, "y": 9007199254740993, "price": 1.50}'));

  assert.deepEqual(given.value?.[0], 1);
  // JSON.parse has rounded the integer and dropped the trailing zero before a decoder sees them.
  assert.equal(given.value?.[1], 9007199254740992n);
  assert.equal(String(given.value?.[2]), "1.5");
  assert.equal(kept.value?.[1], 9007199254740993n);
  assert.equal(String(kept.value?.[2]), "1.50");
});

test("reads an object handed over as a Map, a plain object or an instance alike, an undefined member as absent", () => {
  const named = object(field("name", string()), optionalField("nick", string()));

  assert.deepEqual(named.decode(new Map([["name", "a"]])).value, ["a", undefined]);
  assert.deepEqual(named.decode({ name: "a", nick: undefined }).value, ["a", undefined]);
  class Form {
    name = "a";
    nick = "b";
  }
  assert.deepEqual(named.decode(new Form()).value, ["a", "b"]);
});

test("says why text that is not JSON was not read, in the reader's language", () => {
  const read = int().decodeJson("{");

  const [issue] = read.issues ?? [];
  assert.equal(issue?.messageKey, "invalid_format.json");
  assert.equal(issue?.message(), "not valid JSON");
  assert.equal(issue?.message(Messages.japanese), "JSONとして読めません");
});

test("gives a sum of products as a union the caller narrows by its tag", () => {
  const shape = discriminate("type", {
    circle: object(field("type", literal("circle")), field("radius", double().positive())),
    square: object(field("type", literal("square")), field("side", int().positive())),
  });

  const read = shape.decode({ type: "square", side: 3 });
  assert.ok(read.issues === undefined);
  const [tag] = read.value;
  assert.equal(tag, "square");
  assert.deepEqual(
    shape.decode({ type: "triangle" }).issues?.list.map((i) => [i.path.toString(), i.code, i.meta]),
    [["/type", "not_allowed", { allowed: ["circle", "square"] }]],
  );
});

test("gives an enumeration's symbol as it is declared, whatever case of ASCII it was written in", () => {
  const color = enumOf(["Red", "GREEN"]);

  assert.equal(color.decode("red").value, "Red");
  assert.equal(color.decode("green").value, "GREEN");
  assert.deepEqual(color.decode("blue").issues?.list[0]?.meta, { allowed: ["green", "red"] });
  assert.throws(() => enumOf(["a", "A"]), RangeError);
});

test("relates the parts of a value once they exist, the rule's issues below the decoder's path", () => {
  const period = object(field("start", int()), field("end", int())).flatMap(([start, end]) =>
    start <= end ? ok({ start, end }) : failed(new Issue("invalid_value", { message: "end is before start", path: ["end"] })),
  );
  const trip = object(field("period", period));

  const [issue] = trip.decode({ period: { start: 5, end: 1 } }).issues ?? [];
  assert.equal(issue?.path.toString(), "/period/end");
  assert.equal(issue?.message(Messages.japanese), "end is before start");
});

test("writes a float bound in a message as the float it is, and a decimal at its scale", () => {
  const [low] = double().min(0.5).decode(0.25).issues ?? [];
  const [cheap] = decimal().min(Decimal.parse("1.50") as Decimal).decode(parse("1.2")).issues ?? [];

  assert.equal(low?.message(), "must be at least 0.5");
  assert.equal(cheap?.message(), "must be at least 1.50");
});

test("keeps +0 and -0 apart in a set, and one NaN", () => {
  const read = list(double()).toSet().decode(parse("[0, -0.0, 0.0, 1]"));

  assert.ok(read.value instanceof ValueSet);
  assert.equal(read.value.size, 3);
  assert.ok(read.value.has(-0));
  assert.ok(ValueSet.of([NaN, NaN]).size === 1);
});

test("escapes a path's segments once, and reads back exactly the path it wrote", () => {
  const path = Path.of("a/b", "~c", 2);

  assert.equal(path.toString(), "/a~1b/~0c/2");
  assert.equal(Path.ROOT.toString(), "");
  // A pointer does not say whether a token is a member's name or an index, so neither does a path.
  assert.ok(Path.of("0").equals(Path.of(0)));
  for (const pointer of ["", "/a~1b/~0c/2", "/0", "/9007199254740993", "/007", "/-1", "/"]) {
    assert.equal(Path.parse(pointer).toString(), pointer);
    assert.ok(Path.parse(Path.parse(pointer).toString()).equals(Path.parse(pointer)));
  }
  assert.throws(() => Path.ROOT.child(-1), RangeError);
  assert.throws(() => Path.ROOT.child(2 ** 53), RangeError);
});

test("writes a path and a message in a line as text from the input cannot change what the line says", () => {
  // Every character the table of "Issues in a log" escapes, and the characters just outside each
  // of its ranges, which are written as they are.
  const ranges = [[0x0, 0x1f], [0x7f, 0x9f], [0x2028, 0x2029], [0x61c, 0x61c], [0x200e, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069]];
  let held = "";
  let written = "";
  for (const [from, to] of ranges) {
    for (let c = from as number; c <= (to as number); c += 1) {
      held += String.fromCodePoint(c);
      written += { 0x9: "\\t", 0xa: "\\n", 0xd: "\\r" }[c] ?? `\\u{${c.toString(16)}}`;
    }
  }
  held += "\\";
  written += "\\\\";
  const neighbours = "\u{20}\u{7e}\u{a0}\u{61b}\u{61d}\u{200d}\u{2010}\u{2027}\u{202f}\u{2065}\u{206a}";
  const raw = `${held}${neighbours}:`;
  const issue = new Issue("c", { message: raw, path: [raw] });

  assert.equal(escaped(issue.message()), `${written}${neighbours}:`);
  assert.equal(pathText(issue.path), `/${written}${neighbours.replace("~", "~0")}\\u{3a}`);
  assert.equal(pathText(Path.ROOT), "(root)");
  assert.equal(pathText(Path.of("")), "/");
  // The issue keeps its message and its path as they were.
  assert.equal(issue.message(), raw);
  assert.equal(issue.path.toString(), `/${raw.replace("~", "~0")}`);
});

test("quotes text from the input in an exception's message, read back up to the closing double quote", () => {
  const messageOf = (run: () => unknown): string => {
    try {
      run();
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("nothing was thrown");
  };
  const name = "a\"\n\u202e";
  const named = String.raw`"a\"\n\u{202e}"`;

  assert.equal(messageOf(() => parse(String.raw`{"a\"\n\u202e": 1, "a\"\n\u202e": 2}`)), `not JSON: the member ${named} twice at 32`);
  assert.equal(messageOf(() => parse("\u202e")), String.raw`not JSON: "\u{202e}" at 0`);
  // A character is quoted whole, never by half of a surrogate pair.
  assert.equal(messageOf(() => parse("[\u{1f600}]")), "not JSON: \"\u{1f600}\" at 1");
  assert.equal(
    messageOf(() => string().decode(`${name}\ud800`)),
    String.raw`"a\"\n\u{202e}\u{d800}" holds an unpaired surrogate, and is no string of the input model`,
  );
  const getter = Object.defineProperty({}, name, { enumerable: true, get: () => 1 });
  const refusal = `the member ${named} is a getter, which is code and no value of the input model`;
  assert.equal(messageOf(() => object(field(name, int())).decode(getter)), refusal);
  assert.equal(messageOf(() => dict(int()).decode(getter)), refusal);
  // Raw JSON holds no line feed but in a string's escape, which is a backslash and an n.
  const raw = (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON;
  assert.equal(
    messageOf(() => string().decode(raw(String.raw`"a\"\n` + "\u202e\""))),
    String.raw`raw JSON "\"a\\\"\\n\u{202e}\"" is not a number, and only a number is read from raw JSON`,
  );
  assert.equal(messageOf(() => new JsonNumber(name)), `${named} is not a JSON number`);
});

test("writes an issue as JSON whatever its metadata holds, every number as the number it is", () => {
  const [long_] = long().min(10n).decode(1n).issues ?? [];
  const [big] = long().max(9007199254740992n).decode(parse("9007199254740993")).issues ?? [];
  const [negativeZero] = double().positive().decode(parse("-0.0")).issues ?? [];
  const [float32] = float().min(0.1).decode(0).issues ?? [];
  const [scaled] = decimal().min(Decimal.parse("1.50") as Decimal).decode(parse("1.2")).issues ?? [];
  const tried = oneOf(string(), long().min(5n)).decode(1n).issues;

  assert.equal(
    JSON.stringify(long_),
    '{"path":"","code":"out_of_range","messageKey":"out_of_range.minimum","message":"must be at least 10","meta":{"min":10,"actual":1}}',
  );
  assert.match(JSON.stringify(big), /"meta":\{"max":9007199254740992,"actual":9007199254740993\}/);
  assert.match(JSON.stringify(negativeZero), /"actual":\{"float":"-0"\}/);
  assert.match(JSON.stringify(float32), /"min":0\.1,/);
  assert.match(JSON.stringify(scaled), /"min":"1\.50"/);
  // The issues a one_of_failed lists are written as the specification observes the issues type:
  // with no message key, which only the issue that holds them carries.
  assert.deepEqual(JSON.parse(JSON.stringify(tried)), [
    {
      path: "",
      code: "one_of_failed",
      messageKey: "one_of_failed",
      message: "no variant matched",
      meta: {
        candidates: [
          {
            candidate: 0,
            issues: [{ path: "", code: "type_mismatch", message: "expected string", meta: { expected: "string", actual: "number" } }],
          },
          {
            candidate: 1,
            issues: [{ path: "", code: "out_of_range", message: "must be at least 5", meta: { min: 5, actual: 1 } }],
          },
        ],
      },
    },
  ]);
  // A number of the input model is written as it was read.
  assert.equal(JSON.stringify(parse("[9007199254740993, 1.50, -0]")), "[9007199254740993,1.50,-0]");
});

test("on an engine without JSON.rawJSON, writes a number as a JavaScript number only where that keeps it", () => {
  const json = JSON as { rawJSON?: unknown };
  const raw = json.rawJSON;
  delete json.rawJSON;
  try {
    assert.equal(JSON.stringify(parse("[1, 0.1, 1.0E7, 1.50]")), "[1,0.1,10000000,1.5]");
    assert.throws(() => JSON.stringify(parse("9007199254740993")), {
      name: "RangeError",
      message: "\"9007199254740993\" cannot be written as a JavaScript number, and this engine has no JSON.rawJSON",
    });
    assert.throws(() => JSON.stringify(parse("-0")), RangeError);
  } finally {
    json.rawJSON = raw;
  }
});

test("writes an issue's sentence in the catalogue asked for", () => {
  const read = string().minLength(3).decode("ab");

  assert.equal(read.issues?.toWire(Messages.japanese)[0]?.message, "3文字以上で入力してください");
  assert.equal(issueWire(read.issues?.list[0] as Issue, Messages.japanese).message, "3文字以上で入力してください");
});

test("reads a catalogue of one's own, falling back to another", () => {
  const french = Messages.fromProperties("raoh.invalid_format=format invalide\nraoh.too_short=au moins {min} \\u00e9l\\u00e9ments").fallingBackTo(
    Messages.english,
  );

  const [short] = string().minLength(3).decode("ab").issues ?? [];
  const [email] = string().email().decode("x").issues ?? [];
  const [required] = string().decode(null).issues ?? [];
  assert.equal(short?.message(french), "au moins 3 éléments");
  assert.equal(email?.message(french), "format invalide");
  assert.equal(required?.message(french), "is required");
});

test("writes a value of the input model as the JSON text parse reads it back from", () => {
  const text = '{"b":1.50,"1":[9007199254740993,-0,true,null,"é"],"a":{}}';

  assert.equal(stringify(parse(text)), text);
  // A plain object's members as it holds them, an absent member left out, numbers as they are.
  assert.equal(stringify({ x: 1, y: undefined, z: [2n, -0] }), '{"x":1,"z":[2,-0]}');
  assert.throws(() => stringify(undefined), TypeError);
  assert.throws(() => stringify([NaN]), TypeError);
  // A value that holds a part in many places writes the part's text once: 20 levels, each holding
  // the next twice, read the part at the bottom once, and 40 are refused for a text no string
  // holds, without writing it out.
  let read = 0;
  let shared: unknown = new Proxy([1], {
    getOwnPropertyDescriptor: (target, key) => {
      read += 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  for (let i = 0; i < 40; i += 1) {
    if (i === 20) {
      stringify(shared);
      assert.ok(read < 10, `the bottom read ${read} times`);
    }
    shared = [shared, shared];
  }
  assert.throws(() => stringify(shared), { name: "RangeError", message: /longer than a string can be/ });
  // Where a part held twice nests too deep is told by where it is held, in either order.
  const part = arrays(998);
  assert.throws(() => stringify([part, [[part]]]), TypeError);
  assert.throws(() => stringify([[[part]], part]), TypeError);
  assert.equal(stringify([part, [part]]).length, 2 * 1998 + 5);
});

test("reads a number JSON.rawJSON made as the number it is written as", () => {
  const raw = (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON;

  assert.equal(String(decimal().decode(raw("1.50")).value), "1.50");
  assert.equal(long().decode(raw("9007199254740993")).value, 9007199254740993n);
  assert.equal(stringify([raw("1.50")]), "[1.50]");
  assert.throws(() => string().decode(raw('"text"')), TypeError);
  // And written as that number where an issue holds it, by the same rule that read it.
  const held = new Issue("missing_element", { meta: { expected: raw("12345678901234567890.5") } });
  assert.equal(JSON.stringify(held.toJSON().meta), '{"expected":12345678901234567890.5}');
});

test("writes what a fallback says of an issue no catalogue has a template for, in every language over it", () => {
  const own = (issue: Issue) => `broken: ${String(issue.meta.rule)}`;
  const english = Messages.english.withFallback(own);
  const japanese = Messages.fromProperties(CATALOG_JA_TEXT).fallingBackTo(english);
  const ruled = new Issue("invariant_violation", { meta: { rule: "even" } });

  assert.equal(ruled.message(english), "broken: even");
  assert.equal(ruled.message(japanese), "broken: even");
  assert.equal(ruled.message(Messages.english), "validation failed: invariant_violation");
  // A template, where a catalogue has one, wins over the fallback.
  assert.equal(new Issue("required").message(japanese), "必須です");
  assert.equal(ruled.message(english.withOverrides({ invariant_violation: "rule {rule}" })), "rule even");
});

test("refuses a value another copy of the library made, where it would otherwise be misread", async () => {
  // The sources copied somewhere else are another copy, as one a library brings with it would be,
  // and it finds its own dependencies where an installed copy would, in a node_modules above it:
  // under target/, which nothing keeps.
  const copies = join(import.meta.dirname, "..", "target", "copies");
  mkdirSync(copies, { recursive: true });
  const elsewhere = mkdtempSync(join(copies, "raoh-copy-"));
  cpSync(join(import.meta.dirname, "..", "src"), elsewhere, { recursive: true });
  // A copy is a package of its own, whose package.json says its JavaScript is ES modules.
  writeFileSync(join(elsewhere, "package.json"), JSON.stringify({ type: "module" }));
  // The copy is of the sources as this test runs them: TypeScript, or the JavaScript they compile to.
  const index = join(elsewhere, `index${extname(import.meta.filename)}`);
  const other = (await import(pathToFileURL(index).href)) as typeof import("../src/index.ts");
  const theirs = other.parse("[1.50]") as unknown[];

  assert.throws(() => stringify(theirs), /another copy of @raoh\/core/);
  assert.throws(() => decimal().decode(theirs[0]), /another copy of @raoh\/core/);
  assert.throws(() => new Issue("required").under(other.Path.of("a")), /another copy of @raoh\/core/);
  assert.throws(() => new Issue("required", { path: other.Path.of("a") }), /another copy of @raoh\/core/);
  assert.throws(() => JSON.stringify(new Issue("x", { meta: { bound: other.Decimal.of(1) } })), /another copy/);
  assert.throws(() => failed(new other.Issue("required")), /another copy of @raoh\/core/);
  assert.throws(() => stringify([other.Decimal.of(1)]), /another copy of @raoh\/core/);
  assert.throws(() => decimal().decode(other.Decimal.of(1)), /another copy of @raoh\/core/);
  // A copy's own values are its own.
  assert.equal(other.stringify(theirs), "[1.50]");
  // Where a value is only described, one of another copy is named by its class, as a value
  // outside the model is; and it is compared as itself alone, since this copy runs none of
  // another copy's methods on what it did not make.
  const theirDecimal = other.Decimal.of(1);
  assert.equal(messageForm(theirDecimal), "<Decimal>");
  assert.equal(list(decoder(() => ok(other.Decimal.of(1)))).unique().decode([1, 2]).issues, undefined);
  const described = list(decoder(() => ok(theirDecimal))).unique().decode([1, 2]);
  assert.deepEqual(described.issues?.list[0]?.meta.duplicates, ["Decimal"]);
});

test("writes only what parse reads back, as the value it was, and refuses what the input model has no place for", () => {
  const sparse: unknown[] = [];
  sparse[1] = 1;
  const refused: [string, unknown][] = [
    ["a hole in an array", sparse],
    ["an unpaired surrogate", "\ud800"],
    ["a member name with an unpaired surrogate", { "\udc00": 1 }],
    ["a Map key that is not a string", new Map<unknown, unknown>([[1, "x"]])],
    ["a String object", new String("ab")],
    ["a Date", new Date(0)],
    ["a Set", new Set([1])],
    ["a function", () => 1],
    ["NaN", Number.NaN],
  ];
  for (const [what, value] of refused) {
    assert.throws(() => stringify(value), TypeError, what);
  }
  // A decoder reads a value by the same rule, so what stringify refuses no decoder reads either.
  assert.throws(() => list(int()).decode(sparse), TypeError);
  assert.throws(() => string().decode("\ud800"), TypeError);
  assert.throws(() => dict(int()).decode(new Map<unknown, unknown>([[1, 1]])), TypeError);

  class Form {
    name = "a";
    lines = [1, 2.5];
  }
  const written: unknown[] = [
    null, true, "é😀", "", -0, 1e-7, 1e21, 2n ** 70n, [], {}, [[[]]], new Map<string, unknown>([["1", 1], ["a", [null]]]),
    { b: { c: "\u0000\n\"" }, a: undefined }, new Form(), parse('{"x":1.50,"y":[-0.0,1E+3]}'),
  ];
  for (const value of written) {
    const text = stringify(value);
    assert.equal(stringify(parse(text)), text, text);
  }
});

test("gives the issues at a path, as a form shows them beside a field", () => {
  const order = object(
    field("lines", list(object(field("sku", string().minLength(3)), field("quantity", long())))),
    field("note", string()),
  );
  const read = order.decode({ lines: [{ sku: "A", quantity: "two" }, { sku: "ABC", quantity: 1 }], note: 1 });
  assert.ok(read.issues !== undefined);
  assert.deepEqual(read.issues.at(["lines", 0, "sku"]).map((issue) => issue.code), ["too_short"]);
  assert.deepEqual(read.issues.at(Path.of("lines", 0, "quantity")).map((issue) => issue.code), ["type_mismatch"]);
  assert.deepEqual(read.issues.at(["lines", "0", "quantity"]), read.issues.at(["lines", 0, "quantity"]));
  // Only the issues at the path: none above it, and none below it.
  assert.deepEqual(read.issues.at(["lines", 0]), []);
  assert.deepEqual(read.issues.at(["lines", 1, "sku"]), []);
  assert.deepEqual(read.issues.at([]), []);
  assert.equal(read.issues.at(["note"]).length, 1);
});

test("reads a Decimal as the number it is, at its scale", () => {
  const priced = Decimal.parse("1500.00");
  const read = decimal().decode(priced);
  assert.ok(read.issues === undefined);
  assert.equal(read.value.toString(), "1500.00");
  assert.equal(stringify({ unitPrice: priced, tiny: Decimal.parse("1E-7") }), '{"unitPrice":1500.00,"tiny":1E-7}');
  assert.equal(long().decode(Decimal.parse("2")).value, 2n);
  assert.deepEqual(int().decode(Decimal.parse("2.5")).issues?.list.map((issue) => issue.code), ["type_mismatch"]);
  // What stringify writes of a Decimal, parse reads back as that Decimal.
  const [back] = parse(stringify([Decimal.parse("-0.10")])) as unknown[];
  assert.equal(decimal().decode(back).value?.toString(), "-0.10");
});

test("reads text by notation-199x's rules, whatever the engine's Unicode", () => {
  // U+0085 is White_Space and U+FEFF is not, where String.prototype.trim says the opposite of each.
  assert.equal(string().trim().decode("\u0085 a \u3000").value, "a");
  assert.equal(string().trim().decode("\uFEFFa").value, "\uFEFFa");
  assert.deepEqual(string().nonBlank().decode("\u2028 ").issues?.list.map((issue) => issue.code), ["blank"]);
  assert.equal(string().toLowerCase().decode("ΟΔΥΣΣΕΥΣ").value, "οδυσσευς");
  assert.equal(string().toUpperCase().decode("straße").value, "STRASSE");
  assert.equal(string().normalize().decode("e\u0301").value, "\u00E9");
  assert.equal(string().normalize("NFKD").decode("\uFB01").value, "fi");
  const code = string().pattern("[A-Z]{3}-[0-9]{4}");
  assert.equal(code.decode("ABC-1234").value, "ABC-1234");
  assert.deepEqual(code.decode("ABC-12345").issues?.list.map((issue) => [issue.messageKey, issue.meta.pattern]),
    [["invalid_format", "[A-Z]{3}-[0-9]{4}"]]);
});

test("refuses, when it is made, a decoder no value could be read by", () => {
  assert.throws(() => string().pattern("(?=a)"), SyntaxError);
  assert.throws(() => string().pattern("a{134217728}"), RangeError);
  assert.throws(() => string().normalize("NFX" as never), RangeError);
  const later = LocalDate.parse("2024-12-31")!;
  const earlier = LocalDate.parse("2024-01-01")!;
  assert.throws(() => string().date().between(later, earlier), RangeError);
  // A temporal value is read from text, and not made from fields that may name no day.
  assert.throws(() => new (LocalDate as unknown as new (...a: unknown[]) => LocalDate)(Symbol("made"), 2024, 13, 1), TypeError);
});

test("reads dates, times and instants, and writes them as their observations", () => {
  assert.equal(string().date().decode("+10000-01-01").value?.toString(), "+10000-01-01");
  assert.equal(string().time().decode("10:30:00").value?.toString(), "10:30");
  assert.equal(string().time().decode("10:30:45.1").value?.toString(), "10:30:45.100");
  assert.equal(string().dateTime().decode("2024-02-29T00:00:00.000000001").value?.toString(), "2024-02-29T00:00:00.000000001");
  assert.equal(string().offsetDateTime().decode("2024-01-15T10:30-00:00").value?.toString(), "2024-01-15T10:30Z");
  assert.equal(string().offsetDateTime().decode("2024-01-15T10:30:00+05:30:15").value?.toString(), "2024-01-15T10:30+05:30:15");
  assert.equal(string().iso8601().decode("2026-09-30T24:00:00+09:00").value?.toString(), "2026-09-30T15:00:00Z");
  assert.equal(string().iso8601().decode("+1000000000-12-31T23:59:59.999999999Z").value?.toString(),
    "+1000000000-12-31T23:59:59.999999999Z");
  assert.equal(string().iso8601().decode("-1000000000-01-01T00:00:00Z").value?.toString(), "-1000000000-01-01T00:00:00Z");
  assert.deepEqual(string().iso8601().decode("2016-12-31T23:59:60Z").issues?.list.map((issue) => issue.messageKey),
    ["invalid_format.instant"]);
  assert.equal(JSON.stringify({ at: LocalTime.parse("09:00:00") }), '{"at":"09:00"}');
});

test("tells an offset date-time's sameness from its chronology", () => {
  const nine = OffsetDateTime.parse("2024-01-01T09:00Z")!;
  const ten = OffsetDateTime.parse("2024-01-01T10:00+01:00")!;
  assert.equal(nine.equals(ten), false);
  assert.equal(nine.compare(ten), 0);
  // Neither is before the other, so a bound at one refuses the other on both sides.
  assert.equal(string().offsetDateTime().before(ten).decode("2024-01-01T09:00Z").issues?.list[0]?.messageKey, "out_of_range.before");
  assert.equal(string().offsetDateTime().after(ten).decode("2024-01-01T09:00Z").issues?.list[0]?.messageKey, "out_of_range.after");
  assert.ok(string().offsetDateTime().between(ten, ten).decode("2024-01-01T09:00Z").issues === undefined);
  const read = string().dateTime().after(LocalDateTime.parse("2024-01-01T00:00")!).decode("2023-12-31T23:59");
  assert.deepEqual(read.issues?.toJSON().map((issue) => issue.meta),
    [{ after: "2024-01-01T00:00", actual: "2023-12-31T23:59" }]);
  assert.equal(Instant.parse("1970-01-01T00:00:00Z")?.epochSecond, 0n);
});

// What each temporal value offers is its fields, parse, equals, compare, toString and toJSON, and
// nothing a later change to how it is held would have to keep.
test("offers of each temporal value what it is, and nothing of how it is held", () => {
  const surface = (type: { prototype: object }) => Object.getOwnPropertyNames(type.prototype).sort();
  for (const type of [LocalDate, LocalTime, LocalDateTime, OffsetDateTime, Instant]) {
    assert.deepEqual(surface(type), ["compare", "constructor", "equals", "toJSON", "toString"], type.name);
    assert.deepEqual(Object.getOwnPropertyNames(type).filter((name) => !["length", "name", "prototype"].includes(name)),
      ["parse"], type.name);
  }
  // A temporal value is read from text, and a constructor plain JavaScript calls still makes none.
  assert.throws(() => new (Instant as unknown as new (...a: unknown[]) => Instant)(0n, 0), TypeError);
});

// A value is fixed once made: readonly and private hold only in TypeScript, and a value a decoder
// compares against or an issue reports is one no one holding it can make another.
test("holds every value it makes to what it was made as, whatever plain JavaScript writes", () => {
  const values: object[] = [
    LocalDate.parse("2024-01-01")!, LocalTime.parse("09:00")!, LocalDateTime.parse("2024-01-01T09:00")!,
    OffsetDateTime.parse("2024-01-01T09:00Z")!, Instant.parse("2024-01-01T09:00:00Z")!,
    Decimal.parse("1.50")!, new Float(1.5, 32), new JsonNumber("1.50"), new Issue("required"),
  ];
  for (const value of values) {
    assert.ok(Object.isFrozen(value), Object.prototype.toString.call(value));
    const name = Object.keys(value)[0] as string;
    assert.throws(() => {
      (value as Record<string, unknown>)[name] = 13;
    }, TypeError, Object.prototype.toString.call(value));
  }
  const bound = LocalDate.parse("2024-12-31")!;
  assert.throws(() => {
    (bound as { month: number }).month = 99;
  }, TypeError);
  assert.equal(bound.toString(), "2024-12-31");
  // What an issue's metadata holds is fixed with it, and what the caller handed over is not frozen.
  const allowed = ["a", "b"];
  const issue = new Issue("not_allowed", { meta: { allowed } });
  assert.throws(() => (issue.meta.allowed as string[]).push("c"), TypeError);
  allowed.push("c");
  assert.deepEqual(issue.meta.allowed, ["a", "b"]);
});

test("writes the duplicates of records in a message and as JSON, a bigint as the integer it is", () => {
  // A record is held in metadata as its fields' values, and a record a binding hands over as an object.
  const records = list(object(field("n", long()))).unique();
  const issues = records.decode(parse('[{"n": 9007199254740993}, {"n": 9007199254740993}]')).issues;
  const [duplicate] = issues ?? [];
  assert.equal(duplicate?.message(), "must not contain duplicates: [[9007199254740993]]");
  assert.equal(
    JSON.stringify(issues),
    '[{"path":"","code":"duplicate_element","messageKey":"duplicate_element","message":"must not contain duplicates: [[9007199254740993]]","meta":{"duplicates":[[9007199254740993]]}}]',
  );
  const handed = new Issue("duplicate_element", { meta: { duplicates: [{ n: 9007199254740993n }] } });
  assert.equal(handed.message(), "must not contain duplicates: [{n: 9007199254740993}]");
  assert.match(JSON.stringify(handed), /"meta":\{"duplicates":\[\{"n":9007199254740993\}\]\}/);
});

test("writes any value in a message by what it holds, and says where it stopped", () => {
  const cycle: unknown[] = [1];
  cycle.push(cycle);
  let deep: unknown = 0;
  for (let i = 0; i < 20; i += 1) {
    deep = [deep];
  }
  class Point {
    readonly x = 1;
    readonly y = 2;
  }
  const bare = Object.create(null) as Record<string, unknown>;
  bare.a = 1;

  assert.equal(messageForm(2n ** 70n), "1180591620717411303424");
  assert.equal(messageForm({ a: 1n, b: [Decimal.parse("1.50")] }), "{a: 1, b: [1.50]}");
  assert.equal(messageForm(new Map<unknown, unknown>([["k", 1n], [2n, "v"]])), "{k: 1, 2: v}");
  assert.equal(messageForm(new Set([1, 2])), "[1, 2]");
  assert.equal(messageForm(new Point()), "<Point>");
  assert.equal(messageForm(bare), "{a: 1}");
  assert.equal(messageForm(LocalDate.parse("2026-12-07")), "2026-12-07");
  assert.equal(messageForm(cycle), "[1, <cycle>]");
  assert.equal(messageForm(deep), `${"[".repeat(16)}…${"]".repeat(16)}`);
  assert.equal(messageForm(() => 1), "<function>");
  assert.equal(messageForm(Symbol("s")), "<symbol>");
  assert.equal(messageForm(new Date(0)), "<Date>");
  assert.equal(messageForm(undefined), "undefined");
  const many = messageForm(Array.from({ length: 2000 }, (_, i) => i));
  assert.ok(many.endsWith(", 998, …]"), many.slice(-20));
});

test("reads a value by what it holds, and runs none of the program's code to read it", () => {
  let ran = 0;
  const run = (): never => {
    ran += 1;
    throw new Error("the program's code ran");
  };
  // Every way a value can make reading it run code: a getter of its own, a method the library
  // would otherwise call by its name, a computed tag, a subclass's override of Map or Decimal.
  // An `equals` is what the program says its values mean, which comparing asks (see the test of
  // comparison); none of these is asked of what is only read.
  class Computed {
    readonly x = 1;
    toString(): string {
      return run();
    }
    toJSON(): unknown {
      return run();
    }
    [Symbol.iterator](): Iterator<unknown> {
      return run();
    }
  }
  const getter = Object.defineProperty({ x: 1 }, "y", { get: run, enumerable: true });
  const element = Object.defineProperty([1, 2], 1, { get: run, enumerable: true });
  class Tagged {
    get [Symbol.toStringTag](): string {
      return run();
    }
  }
  class Entries extends Map<string, unknown> {
    override get(): unknown {
      return run();
    }
    override entries(): MapIterator<[string, unknown]> {
      return run();
    }
  }
  class Wider extends Decimal {
    override toString(): string {
      return run();
    }
  }

  // A message writes what each holds, and names what is no value of the model.
  assert.equal(messageForm(new Computed()), "<Computed>");
  assert.equal(messageForm(getter), "{x: 1, y: <getter>}");
  assert.equal(messageForm(element), "[1, <getter>]");
  assert.equal(messageForm(new Tagged()), "<Tagged>");
  assert.equal(messageForm(new Entries([["a", 1]])), "{a: 1}");
  assert.equal(messageForm(new Wider(1n, 0)), "<Wider>");

  // A decoder reads the same, and refuses what it cannot read without running code.
  const pair = object(field("x", int()), field("y", int()));
  assert.throws(() => pair.decode(getter), { name: "TypeError", message: /member "y" is a getter/ });
  assert.throws(() => list(int()).decode(element), { name: "TypeError", message: /element at 1 is a getter/ });
  assert.throws(() => pair.decode(new Tagged()), TypeError);
  assert.throws(() => decimal().decode(new Wider(1n, 0)), TypeError);
  assert.deepEqual(dict(int()).decode(new Entries([["a", 1]])).value, new Map([["a", 1]]));
  assert.deepEqual(object(field("x", int())).decode(new Computed()).value, [1]);

  // An issue admits only values of the model, and holds a copy of each.
  const refused: [string, unknown, RegExp][] = [
    ["a Date", new Date(0), /a Date, which an issue's metadata does not hold/],
    ["a function", () => 1, /a function/],
    ["a getter", getter, /y is a getter/],
    ["a computed tag", new Tagged(), /a Tagged/],
    ["a subclass of Decimal", new Wider(1n, 0), /a Wider/],
    ["an instance of a class of the program's", new Computed(), /a Computed/],
  ];
  for (const [what, value, message] of refused) {
    assert.throws(() => new Issue("custom", { meta: { value } }), { name: "TypeError", message }, what);
  }
  const held = new Issue("custom", { meta: { map: new Entries([["a", 1]]) } });
  assert.equal(held.message(Messages.english.withOverrides({ custom: "{map}" })), "{a: 1}");
  assert.equal(JSON.stringify(held.toJSON().meta), '{"map":{"a":1}}');

  // What a decoder made and puts in an issue is held as it is where it is data, and by its name
  // where it is not.
  const at = new Date(0);
  const stamps = list(decoder(() => ok(at))).unique();
  assert.equal(stamps.decode([1, 2]).issues?.list[0]?.message(), "must not contain duplicates: [Date]");
  const point = new Computed();
  const points = list(decoder(() => ok(point))).unique();
  assert.equal(points.decode([1, 2]).issues?.list[0]?.message(), "must not contain duplicates: [Computed]");
  // An instance of a class with no `equals` is the same as itself alone.
  assert.equal(same(new Computed(), new Computed()), false);
  assert.equal(same(new Tagged(), new Tagged()), false);

  assert.equal(ran, 0);
});

test("refuses metadata that holds itself when the issue is made, whatever holds it", () => {
  const record: Record<string, unknown> = {};
  record.self = record;
  const map = new Map<string, unknown>();
  map.set("self", map);
  const set = new Set<unknown>();
  set.add(set);
  for (const value of [record, map, set]) {
    assert.throws(() => new Issue("custom", { meta: { value } }), { name: "TypeError", message: /holds itself/ });
  }
  // A value held twice is no cycle.
  const shared = [1];
  assert.deepEqual(new Issue("custom", { meta: { both: [shared, shared] } }).meta.both, [[1], [1]]);
});

test("describes what a decoder gave only in text, whatever names the program gave it", () => {
  // A class's name is the program's, and a JavaScript string can hold an unpaired surrogate,
  // which no issue can: the decoder still refuses with an issue, and the issue is written as JSON
  // that reads back.
  class Point {}
  Object.defineProperty(Point, "name", { value: "P\ud800" });
  // Its tag keeps it from being read as a record.
  Object.defineProperty(Point.prototype, Symbol.toStringTag, { value: "Point" });
  const point = new Point();
  const record: Record<string, unknown> = {};
  Object.defineProperty(record, "\udc00", { value: 1, enumerable: true });
  const cases: [unknown, unknown][] = [
    [point, "Object"],
    ["a\ud800", "string with an unpaired surrogate"],
    [record, "Object with a member name that is no text"],
  ];
  for (const [given, named] of cases) {
    const read = list(int().map(() => given)).unique().decode([1, 2]);
    assert.deepEqual(read.issues?.list[0]?.meta.duplicates, [named]);
    const written = JSON.stringify(read.issues);
    assert.ok(written.isWellFormed() && !/\\ud[89a-f]/i.test(written), written);
    assert.doesNotThrow(() => parse(written));
  }
});

test("refuses, where it is given, a string no issue can hold", () => {
  const lone = "\ud800";
  const refused: [string, () => unknown][] = [
    ["an issue's code", () => new Issue(lone)],
    ["an issue's message", () => new Issue("custom", { message: lone })],
    ["metadata", () => new Issue("custom", { meta: { value: [lone] } })],
    ["a metadata member name", () => new Issue("custom", { meta: { [lone]: 1 } })],
    ["a field name", () => field(lone, int())],
    ["a symbol", () => enumOf(["a", lone])],
    ["the literal", () => literal(lone)],
    ["a variant name", () => discriminate("kind", { [lone]: int() })],
    ["an allowed string", () => string().oneOf([lone])],
    ["the prefix", () => string().startsWith(lone)],
    ["the pattern", () => string().pattern(lone)],
    ["a message", () => string().nonBlank(lone)],
    ["a message of a choice", () => literal("a", { message: lone })],
    ["a path segment", () => Path.of(lone)],
    ["a template", () => Messages.empty().withOverrides({ required: lone })],
  ];
  for (const [what, make] of refused) {
    assert.throws(make, TypeError, what);
  }
});

test("refuses, when it is made, a value its type does not hold", () => {
  assert.throws(() => new Float(1, 16 as never), RangeError);
  assert.throws(() => new Decimal(1 as never, 0), TypeError);
  assert.throws(() => new JsonNumber(1 as never), TypeError);
  assert.throws(() => new JsonNumber("1."), SyntaxError);
  assert.throws(() => new Issue(1 as never), TypeError);
  assert.throws(() => new Issues([{ code: "required" } as never]), TypeError);
});

/** `levels` arrays, each holding the next, around an empty one. */
function arrays(levels: number): unknown {
  let value: unknown = [];
  for (let i = 0; i < levels; i += 1) {
    value = [value];
  }
  return value;
}

test("reads through lazy a value nested as deep as parse reads, and gives an issue below that rather than overflow", () => {
  const tree: ListDecoder<unknown> = list(lazy(() => tree));
  // The deepest array parse reads is 999 segments down; a value handed over may be one level deeper.
  assert.equal(tree.decode(arrays(1000)).issues, undefined);
  const past = tree.decode(arrays(5000)).issues?.list;
  assert.equal(past?.length, 1);
  assert.equal(past?.[0]?.messageKey, INVALID_FORMAT_DEPTH);
  assert.equal(past?.[0]?.path.segments().length, 1001);
  assert.equal(past?.[0]?.message(), "nested more than 1000 levels deep");

  // Every decoder a level passes through costs the stack one call, and an issue made at the bottom
  // has the room it needs there.
  const any: Decoder<unknown> = oneOf(
    int(),
    list(lazy(() => any)).minSize(0).map((v) => v),
    object(field("a", lazy(() => any))).nullable(),
  );
  let mixed: unknown = 1;
  for (let i = 0; i < 1000; i += 1) {
    mixed = i % 2 === 0 ? [mixed] : { a: mixed };
  }
  assert.equal(any.decode(mixed).issues, undefined);
  let failing: unknown = "x";
  for (let i = 0; i < 1000; i += 1) {
    failing = [failing];
  }
  assert.equal(tree.decode(failing).issues?.list[0]?.path.segments().length, 1000);

  // What an issue says of a value is said as deep as decoding reads, and each shared part once.
  const deep = tree.contains(arrays(5000) as unknown[]).decode([]).issues?.list[0];
  assert.equal(deep?.code, "missing_element");
  let shared: unknown = [];
  for (let i = 0; i < 40; i += 1) {
    shared = [shared, shared];
  }
  assert.equal(tree.contains(shared as unknown[]).decode([]).issues?.list[0]?.code, "missing_element");

  // A lazy decoder that reads its input again where it is, reading nothing below it, never ends.
  const loop: Decoder<unknown> = oneOf(int(), lazy(() => loop));
  assert.throws(() => loop.decode("x"), { name: "TypeError", message: /within itself/ });
  assert.equal(lazy(() => lazy(() => int())).decode(1).issues, undefined);
  assert.throws(() => lazy(1 as never), TypeError);
  // The same input at another path of the same depth is read on; at a path equal to its own, made
  // anew, it would never end, and is refused there.
  const elsewhere: Decoder<unknown> = lazy(() => decoder((input, path) => elsewhere.decodeAt(input, path.isRoot ? Path.of("a") : Path.parse("/b"))));
  assert.throws(() => elsewhere.decode(1), { name: "TypeError", message: /at \/b within itself/ });
  const named: Decoder<unknown> = lazy(() => decoder((input, path) => named.decodeAt(input, path.isRoot ? Path.of("a") : Path.of("x\ny:"))));
  assert.throws(() => named.decode(1), { name: "TypeError", message: /at \/x\\ny\\u\{3a\} within itself/ });

  // A throw from the function keeps nothing, and the next use asks it again; a function that uses
  // the decoder it is making is refused.
  let asked = 0;
  const once = lazy(() => {
    asked += 1;
    if (asked === 1) {
      throw new RangeError("not yet");
    }
    return int();
  });
  assert.throws(() => once.decode(1), { name: "RangeError" });
  assert.equal(once.decode(1).issues, undefined);
  const unmade = lazy((): Decoder<number> => {
    throw new RangeError("never");
  });
  assert.throws(() => unmade.decode(1), { name: "RangeError" });
  assert.throws(() => unmade.decode(1), { name: "RangeError" });
  const making: Decoder<number> = lazy(() => (making.decode(1), int()));
  assert.throws(() => making.decode(1), { name: "TypeError", message: /it is making/ });

  // A decoder of the program's that reads each part with decode starts each at the root, and the
  // lazy decoder holding it still counts how deep the part is in the whole: 5000 levels give the
  // issue rather than overflow.
  const parts: Decoder<unknown> = lazy(() =>
    decoder((input) => {
      if (!Array.isArray(input)) {
        return ok(input);
      }
      const read = parts.decode(input[0]);
      return read.issues === undefined ? ok([read.value]) : read;
    }));
  assert.equal(parts.decode(arrays(5000)).issues?.list[0]?.messageKey, INVALID_FORMAT_DEPTH);
});

test("calls a decoder's own decodeAt and a field's own readAt where its class has one", () => {
  class Shouting extends Chain<string> {
    override decodeAt(): ReturnType<Decoder<string>["decodeAt"]> {
      return ok("X");
    }
  }
  class Fixed extends Field<number> {
    override readAt(): ReturnType<Field<number>["readAt"]> {
      return ok(7);
    }
  }
  assert.deepEqual(list(new Shouting(() => ok("a"))).nullable().decode(["a"]).value, ["X"]);
  assert.deepEqual(object(new Fixed("n", () => ok(0))).decode({}).value, [7]);
});
