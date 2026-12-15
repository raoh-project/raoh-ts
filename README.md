# raoh-ts

TypeScript implementation of [Raoh](https://github.com/raoh-project/raoh-specification), a decoder
library for turning untyped boundary input into typed domain values. It is published to npm as
`@raoh/core`.

It is built around a parse-don't-validate approach:

- decode at the boundary
- keep invalid states out of the domain model
- return failures as values instead of throwing
- attach structured errors to precise paths

When the input is wrong, a decoder reports every problem it found, each with the JSON Pointer of
where it was, instead of stopping at the first one.

## Installation

```sh
npm install @raoh/core
```

It is an ES module, and runs on Node 22 and later and in current browsers. It depends on
[`@raoh/notation-199x`](https://github.com/raoh-project/notation-199x), which reads text by the
rules Raoh and Souther share: the `White_Space` set, Unicode 18.0.0 case mapping and normalization,
the pattern language and the grammar of dates and times. JavaScript's own `trim`, `toLowerCase`,
`normalize` and `RegExp` answer by the Unicode version of the engine, so a string read on one
browser would be read otherwise on another. The tables those rules read are about 80 KB of a bundle,
gzipped, and come with `string()`, whose operations they are.
Working on raoh-ts itself takes Node 22.18.0 or later, which runs the tests as the TypeScript they
are written in; `package.json` says the first in `engines` and the second in `devEngines`.

## Quick start

```ts
import { field, int, object, string } from "@raoh/core";

class User {
  constructor(readonly email: string, readonly age: number) {}
}

const user = object(
  field("email", string().email()),
  field("age", int().range(0, 150)),
).map(([email, age]) => new User(email, age));

const read = user.decode({ email: "not an email", age: 200 });
if (read.issues !== undefined) {
  console.log(JSON.stringify(read.issues));
  // [{"path":"/email","code":"invalid_format","messageKey":"invalid_format.email",
  //   "message":"not a valid email","meta":{}},
  //  {"path":"/age","code":"out_of_range","messageKey":"out_of_range.range",
  //   "message":"must be between 0 and 150","meta":{"min":0,"max":150,"actual":200}}]
} else {
  read.value; // a User
}
```

## The model

### `Decoder<T>`

A decoder is a value that describes how to read an input. What it gives depends on the input
alone, so it can be kept in a module-level constant and shared.

```ts
abstract class Decoder<T> {
  decode(input: unknown): Result<T>;
  decodeJson(text: string): Result<T>;
  decodeAt(input: unknown, path: Path): Result<T>;
  map, flatMap, refine, nullable, withDefault, recover, recoverWith
}
```

`Result<T>` is `{ value: T }` or `{ issues: Issues }`; checking `issues` narrows it.

The operations of each kind of value are methods of its decoder and give a decoder of the same
kind, so they chain: `string().minLength(3).maxLength(20)`, `int().positive()`,
`list(string()).nonempty().unique()`. Each operation that checks something takes an optional last
argument, a sentence to give in place of the catalogue's.

### `Issue` and `Issues`

Each issue has a `path` (a `Path`, written as a JSON Pointer), a `code` such as `out_of_range`, a
`messageKey` such as `out_of_range.minimum`, and `meta`, what else it says, such as `min` and
`actual`. An issue carries no sentence of its own: `issue.message()` writes one from the English
catalogue and `issue.message(Messages.japanese)` from the Japanese one. The only sentence an issue
carries is one its maker gave, which every catalogue leaves as it is.

A catalogue has a template for the issues of the Raoh Specification. A library that gives issues
of its own, which no catalogue knows, says what to write for them with
`Messages.english.withFallback((issue) => ...)`; a catalogue that does have a template for such an
issue still wins over it.

The codes, message keys and metadata are those of the Raoh Specification, which Raoh for Java, Go,
Rust and PHP follow too, so the same client-side handling works for all of them.

`Issues` keeps them in the order they were found. `flatten()` groups the sentences by path, and
`at(path)` gives the issues at one path, what a form shows beside the field it names:
`issues.at(["lines", 0, "sku"])` is those of the first line's `sku`, and none of those above or
below it.

A path is a JSON Pointer's reference tokens, each kept as its text. RFC 6901 leaves it to the
value a token is applied to whether `0` names a member or an index, and a `Path` says no more
than its pointer does, so `Path.parse(path.toString())` is always the same path.

### Issues as JSON

`JSON.stringify(issues)` writes `[{path, code, messageKey, message, meta}]`, with the English
sentence; `issues.toWire(Messages.japanese)` gives the same with another catalogue's. Each
metadata value is written as the Raoh Specification observes it
([observation.md](https://github.com/raoh-project/raoh-specification/blob/main/spec/observation.md)):

| Value | JSON |
|-------|------|
| int32, int64 | a number, all its digits |
| float32, float64 | its canonical decimal as a number (`0.1` for the float32 nearest 0.1, `1.0E7`), or `{"float": "-0"}`, `{"float": "NaN"}`, `{"float": "+Infinity"}`, `{"float": "-Infinity"}` |
| decimal | a string, at its scale (`"1.50"`, `"1E+3"`) |
| list, set | an array |
| map, record | an object |
| temporal | its text |
| the candidates of `one_of_failed` | an array of `{candidate, issues}`, each issue `{path, code, message, meta}` with no `messageKey`, as the specification observes the issues type |

No number is rounded on the way out: an int64 beyond 2⁵³ is written with all its digits through
`JSON.rawJSON`. On an engine that has no `JSON.rawJSON`, a number that a JavaScript number would
change makes `JSON.stringify` throw a `RangeError`, rather than write another number.

An issue's metadata holds values of the value model — null, booleans, strings, numbers, bigints,
`Float`, `Decimal`, `JsonNumber`, the temporal values, the issues of a `one_of_failed` — and
lists, sets, maps and records of them. A record is a plain object, and a map is a `Map` of text
keys, as the specification's map is from strings. An issue holds a copy of its own, made when it
is made, which nothing can change: a list as a frozen array, a set as a `ValueSet`, and a map or a
record as a frozen plain object. It refuses with a `TypeError` anything else: a function, a
`Date`, an instance of a class of the program's, an object with a getter, a `Map` with a key that
is not text, a list with a hole, a value of this library's classes that their constructor did not
make, a value that holds itself, and a string or a member name with an unpaired surrogate.

Whatever an issue holds, its JSON can be written. The specification sets no bound, and this
library sets one of its own: the metadata of an issue, as its JSON writes it, nests at most 1000
levels and writes at most 1,000,000 values. That is counted over the whole value, the metadata of
other issues it is made of included, and a value held in many places is counted at each, since the
JSON writes it at each. A float JSON cannot carry as a number, such as NaN, is counted as the
object its JSON writes, `{"float": "NaN"}`. A metadata value past either is refused when the issue
is made.

What a decoder decoded and puts in an issue, as `unique()` puts the duplicates and `oneOf` the
candidates' issues, is held as it is where it is such a value, and named where it is not, since a
function given to the decoder may have made it anything: a value outside the model by its class
(`Date`, `Point`); a list, set, map or record that holds itself, or is part of one that does, by
its class, from wherever it is reached; and a list, set, map or record whose JSON would write more
than 1,000,000 values, by its class, whatever order its parts are in. An issue's metadata is a
record still: where the record a decoder makes would go past the bound, each of its members that
holds values is named. A value whose JSON would nest past 1000 levels is held from the top to half of them,
and what nests below is named: so the candidates of a `one_of_failed` keep the issues found first,
and an issue made of such a value, as the next `one_of_failed` up is, nests past the bound again
only after as many levels more. The same value is described the same way in whatever order its
parts are read. A set some member of which is named is held as a list, since two members named
alike are still two. A decoder's issue is made whatever the input.

What a decoder is configured with is read once, where the decoder is made. A value it compares
with, as `contains` and `containsAll` do, is fixed twice over there: once as `same` compares it,
and once as the decoder's `metaValue` says it in an issue, which is handed the value itself. The
first fixes both what the value holds and how each part is compared: each list, set, map and record
of the model in it is copied, once however many times it is held, and each value outside the model
is kept with the way it is compared, by its `equals` or as itself alone. So a list compared as
itself alone for holding itself is compared so even after it no longer holds itself. Allowed values, bounds and variants are refused there where an issue would refuse them.

An issue holds only text, as JSON and every Raoh read it, and a JavaScript string can hold an
unpaired surrogate. So whatever a caller configures that an issue may come to say — a field name,
a symbol, a literal, a variant name, an allowed string, a prefix, a pattern, a message, a path
segment, a template — is refused with a `TypeError` where it is given, not where an input first
makes an issue of it. A name the program gave a class is used to name a value only where it is
text, and otherwise the value is named `Object`.

Reading a value runs none of the program's code. A decoder, an issue, a message and the JSON read
an object by its own properties that hold values, an array by its indexes, a `Map` and a `Set` by
what `Map` and `Set` hold, and this library's values through its own classes. A `Map` and a `Set`
are told by what JavaScript holds them with, not by their prototype, so an object made with
`Object.create(Map.prototype)` is no map. A value of this library's classes is one only where its
own constructor made it: each constructor records its own class, so `Reflect.construct(Decimal,
args, Issues)` makes neither a decimal nor issues. A constructor that takes what only the library may hand it refuses
any other caller, `Reflect.construct` included: `Path`, `ValueSet` and `Messages` are made through
their static methods, the temporal values by parsing. A member that is a getter is refused where a
decoder reads it, and a `toString`, `toJSON` or iterator the program defines is never called. What
reads a string, such as `Path.parse`, `Decimal.parse`, `decodeJson` and the `JsonNumber`
constructor, refuses anything else with a `TypeError` before it asks it for anything. What a
program configures the library with is read the same way, whatever type TypeScript gives the
parameter: an array of allowed values, symbols, known fields, required elements, issues or path
segments by its indexes, so its `map` and iterator are never called, and an object of options, an
issue's init, a property of an encoder and the overrides of a catalogue by the properties it holds.
An element, option or member that is a getter, and an array that is no array, are refused with a
`TypeError` where they are given. So is a function that is none, and a decoder, a field, an encoder
or a message resolver that lacks a method it is asked for or has a getter in its place: each method
is read as a value, once, and only called. A function is called as the language calls one, never
through its own `call`, `apply` or `bind`, which it may hold as anything. A path, an issue or a decimal handed to a method that
takes one is refused unless this copy of the library made it, before anything of it is read.
`ValueSet.of` reads an iterable that is no array by its iterator, which is what it takes. A list
decoder's `metaValue` reads each list by its indexes too, so what an issue says of a required
element is what was compared, and a list held in many places is said once for each decoder that
says it. Every decoder whose values hold what other decoders gave says them as those decoders do: a
map by its value decoder, an object's values by their fields, a set by its element decoder, and a
`refine`, a `strict` object, `nullable`, `withDefault` and `recover` as the decoder they wrap; a
check keeps the class of the decoder it is added to, and so how it says its values. `map`,
`flatMap`, `oneOf` and the discriminated unions give a value no one decoder gave, and say it as it
is. One `metaValue` called from outside any other is one saying, which every `metaValue` it
reaches is part of: a class of the program's that extends a list decoder and calls
`super.metaValue`, and the decoders within a `lazy` one, so that what is shared is said once and a
lazy decoder says no deeper than 1000 lazy decoders. A `metaValue` of the program's, the `says` of a `Field`
it makes and the function it gives `lazy` are the program's code, and what a saying gives them is
theirs to change, as are the lists they make: every `metaValue` they call, `super.metaValue`
included, says its value anew, asks anew whether a list has a hole, and keeps nothing of either,
so the time they take on a value that shares its parts is theirs to bound.
What they give is kept as what the decoder said, wherever the part is held again. A `Proxy` is what
JavaScript leaves no way around: it is read through its traps.

Comparing is another question: what the program's values mean is the program's to say. `same`,
and so `unique`, `contains`, `containsAll` and `ValueSet`, compares two values of the model as the
model does, a set by its members each counted once and a map by its members in any order, and a
value outside it by the `equals` its class has, or as itself alone where it has none; a getter
named `equals` is no such method, and is not run. A comparison reads each value it is given once,
as it is then, into a frozen copy of its own, as `contains` fixes its element, and compares the
copies; so what it finds holds whatever runs before it is done, and `unique`, `containsAll` and
`ValueSet.of` read every value before they compare any. Within one comparison two values compared once
are not compared again, whatever the answer, an `equals` asked once a pair. So values of the model
that share their parts are compared in time that grows with the parts, not with the places they
are held. The answer for a pair is kept for that comparison alone, so `unique` over many values
keeps no answer for each pair of them. An `equals` is the program's code, which may make values of
its own and change them: a `same` it asks is a comparison of its own, which uses nothing the one
that asked it found and keeps nothing for it, so the time an `equals` that compares its parts
with `same` takes on values that share them is its own to bound. A list,
set, map or record that holds itself or nests deeper than 1000 is outside the model, so a
comparison always ends. Whether a value is in the model is told from the whole of what it holds,
read once, so it does not depend on what was compared before it. A value that carries the name of one of this library's classes and that
no constructor of this copy made, one of another copy included, is the same as itself alone: the
library runs its own methods only on what it made.

That is the one place the library runs code of the program's, and it relies on the contract an
`equals` keeps in Java: reflexive, symmetric and transitive, the same answer for values that have
not changed, an end, and no change to anything. `same` is an equivalence, and ends, wherever the
`equals` it asks keep it. A value of the program's that a decoder compares with is the program's
to keep as it was.

A message writes each metadata value in its message form, which `messageForm` gives: the
specification's forms for the types that have one, and for the values of the others that metadata
holds a bigint in decimal, a set as a list, a map as `{key: value}` and a record as
`{name: value}`. It answers for any value: one that is no value of the model is written by its
name (`<Date>`, `<Point>`, `<function>`), a getter as `<getter>`, a value held in itself as
`<cycle>`, and a value deeper than 16 or past the first 1000 a message writes as `…`, where it also
stops reading.

## Combining decoders

`object` reads its fields from the same input and gives their values as a tuple, in order. Every
field is read, so every failing one is reported.

```ts
const point = object(field("x", int()), field("y", int())).strict();
point.decode({ x: "1", y: 2, z: 3 }).issues?.list.map((i) => i.path.toString()); // ["/x", "/z"]
```

A rule that relates the parts runs once the parts exist, with `flatMap`. The paths of the issues it
gives are read below where the decoder is:

```ts
const period = object(field("start", int()), field("end", int())).flatMap(([start, end]) =>
  start <= end
    ? ok({ start, end })
    : failed(new Issue("invalid_value", { message: "must not be before start", path: ["end"] })),
);
```

`discriminate("type", { circle, square })` reads the variant a tag names, and its type is the
union of the variants'. `oneOf(a, b)` gives the first candidate that succeeds. `enumOf`,
`literal`, `list`, `dict`, `optionalField`, `optionalNullableField`, `flat`, `nullable`,
`withDefault` and `recover` are as the specification describes them.

A decoder that holds itself, for an input that nests without a fixed depth, is made with `lazy`,
which asks for the decoder it reads with the first time it is used:

```ts
type Category = [string, Category[]];
const category: Decoder<Category> = object(field("name", string()), field("children", list(lazy(() => category))));
```

A run goes at most 128 lazy decoders deep, counted along the chain of calls that reached the
decoder being run, as the Raoh Specification's evaluation.md says. The path a decoder is given
carries the count, and a lazy decoder hands the decoder within it the same location one deeper; the
depth one field, element or candidate reaches is not carried to the next. A run that would enter
the 129th stops there, before the function given to `lazy` is asked and before any decoder within
is run, and throws `EvaluationLimitExceededError`, whose `limit` is 128 and whose `path` is where the
lazy decoder it did not enter is. The message writes that path as a line of a log writes one, with
a colon, a line feed and the other characters the specification escapes written as escapes, and the
root as `the root`:

```ts
try {
  category.decode(input);
} catch (e) {
  if (e instanceof EvaluationLimitExceededError) {
    // e.limit === 128; e.path is where the run stopped
  }
}
```

A stopped run says nothing about whether the input conforms, so the stop is not an issue: `recover`
does not replace it, `oneOf` does not try the next candidate, and an object, a list or a map does
not gather it or read on. It ends the whole run. A decoder of the program's that reads a part as
part of its run hands on the path it was given, or one made from it, such as `path.child(name)`; a
`decode`, or a `decodeAt` from `Path.ROOT` or a path made by `Path.of` or `Path.parse`, begins a run
of its own, and recursion across such runs is the program's to bound. The limit bounds recursion
through `lazy`, apart from how deep `parse` lets a JSON text nest; it does not promise that every
decoder fits on the stack. An issue keeps its path without the count, so a path taken from an
issue begins a run of its own too.

Where the function given to `lazy` throws, so does the use that asked for its decoder, and the next
use asks again; a function that uses the decoder it is making is refused with a `TypeError`. What
an issue says of a value, as `contains` says the element it is to find, is said through as many
lazy decoders as `parse` reads levels, 1000, and below that the value is named.

## Input

A decoder reads the input model of the specification: what a JSON text denotes, with every number
kept as it is written. `parse(text)` and `decoder.decodeJson(text)` read a JSON text into it, every
number a `JsonNumber` holding its lexeme and every object a `Map` holding its members in order.

A decoder also reads what an application already has: plain objects, arrays, strings, booleans,
`null`, and numbers as JavaScript `number` or `bigint`, as a `Decimal`, which is read at its scale,
or as `JSON.rawJSON` makes them, which keeps their text. `undefined` is an absent value. An object is a `Map` of string keys, or an object
`Object.prototype.toString` calls `Object`: a plain object, or an instance of a class of the
program's that gives itself no other name with `Symbol.toStringTag`. One whose tag a getter
computes is refused, since naming it would run the getter. What the input model has no place for — a string holding an
unpaired surrogate, an array with a hole, a `Date`, a `Set`, a `String` object — is refused with a
`TypeError` rather than read as some other value. Such a
number has already been converted, so a decoder reads the number it is, not the text it was:
`1.50` read by `JSON.parse` is 1.5, and `decimal()` gives it with scale 1; an integer beyond 2⁵³
has already been rounded. Read the text with `parse` where that matters.

A value that holds one part in many places denotes the JSON text with the part written at each,
and a decoder reads it as it would that text: the part once at each place, with each place's
issues at its own path. So decoding it takes as long as decoding the text would, and a value of a
few objects, each holding the one below twice, denotes a text, and gives issues, that grow twice
over with each level. `parse` never makes such a value; one the application builds is read as
what it denotes.

`stringify(value)` writes a value of the input model back as JSON text, reading it by the same
rule, so that whatever it writes `parse` reads back as the value it was:
each number as its lexeme and each object's members in order. It is how a value is handed on to
something that reads JSON text, without a number rounded or a member moved, which
`JSON.stringify` does to a `Map` and to an object's integer-like member names. An array or object
held in many places is written once and its text used wherever it is held, so a value that shares
its parts is written in time that grows with its parts and its text; one whose text is longer than
a string can be is refused with a `RangeError`.

`asArray(value)` and `asObject(value)` give the elements of an array and the members of an object
of the input model, in order, as a decoder reads them, and `undefined` for a value of another kind.
A library built on Raoh that changes a value before handing it to a decoder, such as one that reads
a form's text as numbers, reads it by these and not again its own way: what they refuse, a decoder
refuses, with the same `TypeError`, and no code of the program's runs to read a value, an array
subclass's `map` and iterator included.

The values a decoder gives are a `number` for `int`, `float` and `double`, a `bigint` for `long`, a
`Decimal` (a coefficient and a scale) for `decimal`, a `ValueSet` for `toSet`, which tells +0 from
-0 as a JavaScript `Set` does not, and a `Map` for `dict`.

`string().date()`, `.time()`, `.dateTime()`, `.offsetDateTime()` and `.iso8601()` give a
`LocalDate`, a `LocalTime`, a `LocalDateTime`, an `OffsetDateTime` and an `Instant`, this library's
own. A date, a date-time and an offset date-time hold the years from -999999999 to 999999999 in the
fields they are written in. An instant holds the moments on the UTC time-line from the first second
of year -1000000000 to the last of year 1000000000, a year further on either side, since an offset
and an hour 24 move a moment across the end of a year; its seconds are a `bigint`. Both are beyond
what a JavaScript `Date` holds. `equals` compares every part, and `compare` is the chronology `before`,
`after` and `between` go by, which for an offset date-time is the instant alone: `09:00Z` and
`10:00+01:00` are different values and neither is before the other. `toString` and `toJSON` write
the observation of the specification, and `LocalDate.parse("2024-02-29")` and the others read the
text a decoder reads, which is the only way one is made.

## A library built on Raoh

A library whose decoders, issues or paths an application combines with its own, as Souther's
`@souther/wasm` offers each type of a model as a `Decoder`, depends on `@raoh/core` as a peer
dependency, so that the library and the application share one copy. A value one copy made is no
instance of another copy's classes; where one is met anyway, such as a `Path` or a `JsonNumber` of
another copy, it is refused with a `TypeError` that says so, rather than read as some other value.

## Conformance

raoh-ts is checked against the [Raoh Specification](https://github.com/raoh-project/raoh-specification)
at the commit `conformance/spec.lock` pins, with the verifier of that commit:

```sh
scripts/conformance.sh
```

Raoh Specification 0.9 — core: conformant; encode: conformant; messages-en: conformant;
messages-ja: conformant.

## Releasing

`@raoh/core` is published by the `Publish` workflow and by nothing else. `package.json` on `develop`
holds the next version as `X.Y.Z-dev`. A push to `develop` publishes the commit it brings, once CI
has passed on it, as `X.Y.Z-dev.N.YYYYMMDDHHMMSS.gHHHHHHHHHHHH` under the dist-tag `dev`: `N` is how
many commits the commit holds, itself and every one before it, then the time of the commit, then the
commit. npm takes a version once and never again, so a development version is a commit, as a
timestamped Maven snapshot is. A later commit on `develop` holds every one before it, so its `N` is
greater and SemVer orders the versions as `develop` does; the time does not, since a commit can be
dated before its parent, and two can be made in one second.

`dev` names the newest state of `develop`, and not whichever run happened to publish last. Just
before it publishes, a run asks `develop` as it is then whether a later commit has reached it, and
where one has, it publishes nothing and leaves `dev` to that commit's run; one run publishes at a
time, so the run that finds itself newest publishes before any later commit's run asks, whatever
order GitHub starts the runs in. So the commits of one push but the last, and a push a later one
overtakes before its run publishes, have no version of their own; and where the later commit's run
fails, `dev` stays where it was until a push whose run passes.

`npm install @raoh/core` takes `latest`, which is a release, and a range written for releases,
`^0.9.0`, takes no development version: npm takes a prerelease only for a range that names one of the
same `X.Y.Z`, and `^0.9.0-dev.1` takes every later one. So a project that means one
commit writes its version exactly, `npm install --save-exact @raoh/core@<version>`, as `npm install`
otherwise saves a range.

`scripts/publish.sh` says what version a ref makes, under which dist-tag, and publishes it, and CI
takes each path it can take as a dry run on every pull request (`scripts/try-publish.sh`), so each
is taken before a push takes it. A release is a tag:

1. On a branch from `develop`, set `package.json`'s version to `X.Y.Z` and open a pull request to
   `main`.
2. Merge it, and tag the merge commit on `main` `vX.Y.Z`. The workflow fails a tag that is not `v`
   and a version, that is not the version `package.json` holds, or that names a commit not on
   `main`. It runs the whole of CI on the commit, and only once that passes publishes `X.Y.Z`: under
   `latest` where it is newer than what `latest` names as it is published, and otherwise, as a patch
   of an older line or one whose run comes after a newer release's, under `release-X.Y.Z`, which
   names it and nothing else. `latest` only ever moves to a newer release, so once every run has run
   it names the newest release published, whatever order the runs ran in. What it names is asked of
   the registry, which holds what was published, so a tag the workflow refused, or whose run failed,
   has no say in it.
3. Merge `main` back into `develop`, and set `package.json` there to `<next version>-dev`.

The workflow logs in with nothing: npm proves to the registry that it runs in this workflow of this
repository, which the package's settings on npmjs.com name as its trusted publisher, and the
registry records with each version the commit and the run it was built in. A trusted publisher is
named for a package that exists, so the package's first version is published by hand from a
checkout, and the trusted publisher named after it: repository `raoh-project/raoh-ts`, workflow
`publish.yml`, with `npm publish` allowed. A trusted publisher named since September 3, 2026 allows
`npm stage publish` and allows `npm publish` only where it is chosen, and the workflow publishes with
`npm publish`. It needs nothing else: it reads what `latest` names from the registry without
logging in, as anyone can of a public package.

## License

Apache License 2.0
