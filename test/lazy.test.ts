// How deep a run goes into lazy decoders, and what a run that would go deeper does: what the Raoh
// Specification's evaluation.md asks an implementation to test, since no case of its suite runs
// `lazy`.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Decoder,
  EvaluationLimitExceededError,
  Path,
  decoder,
  dict,
  field,
  int,
  lazy,
  list,
  object,
  ok,
  oneOf,
  recover,
  recoverWith,
  string,
} from "../src/index.ts";

/** A node `levels` nodes above a leaf, each holding the next as the one element of `children`. */
function chain(levels: number): unknown {
  let value: unknown = { name: "leaf", children: [] };
  for (let i = 0; i < levels; i += 1) {
    value = { name: "node", children: [value] };
  }
  return value;
}

/** A decoder of a tree whose nodes' names `name` reads, recursing through an object, its field and a list. */
function treeOf(name: Decoder<unknown>): Decoder<unknown> {
  const node: Decoder<unknown> = object(field("name", name), field("children", list(lazy(() => node))));
  return node;
}

/** The path of the element `levels` nodes down a chain. */
function down(levels: number): Path {
  let path = Path.ROOT;
  for (let i = 0; i < levels; i += 1) {
    path = path.child("children").child(0);
  }
  return path;
}

/** Whether `e` is the stop of a run at `path`. */
function stoppedAt(path: Path): (e: unknown) => boolean {
  return (e) => e instanceof EvaluationLimitExceededError && e.limit === 128 && e.path.equals(path);
}

const itself: Decoder<unknown> = lazy(() => itself);

test("decodes a tree as deep as 128 lazy decoders, and stops one deeper before it makes the lazy decoder's", () => {
  // A lazy decoder of its own at each level, so that which of them were made is seen.
  const made: number[] = [];
  const nodeAt = (level: number): Decoder<unknown> =>
    object(field("name", string()), field("children", list(lazy(() => (made.push(level + 1), nodeAt(level + 1))))));

  assert.equal(nodeAt(0).decode(chain(128)).issues, undefined);
  assert.equal(made.length, 128);

  made.length = 0;
  assert.throws(() => nodeAt(0).decode(chain(129)), stoppedAt(down(129)));
  // The 128 entered were made; the 129th, which the run did not enter, was not.
  assert.deepEqual(made, Array.from({ length: 128 }, (_, i) => i + 1));
});

test("stops a lazy decoder that is its own decoder, which reads no input", () => {
  assert.throws(() => itself.decode(1), stoppedAt(Path.ROOT));
});

test("keeps a run stopped within recover, recoverWith and oneOf, and runs no candidate after it", () => {
  assert.throws(() => recover(itself, "fallback").decode(1), stoppedAt(Path.ROOT));
  assert.throws(() => recoverWith(itself, () => "fallback").decode(1), stoppedAt(Path.ROOT));
  let second = 0;
  const after = decoder(() => (second += 1, ok("second")));
  assert.throws(() => oneOf(itself, after).decode(1), stoppedAt(Path.ROOT));
  assert.equal(second, 0);
});

test("neither gathers a stop nor reads a later part, in each decoder that gathers issues", () => {
  let later = 0;
  const spy = decoder((input) => (later += 1, ok(input)));
  const stops = decoder((input, path) => itself.decodeAt(input, path));

  assert.throws(() => object(field("a", stops), field("b", spy)).decode({ a: 1, b: 2 }), stoppedAt(Path.of("a")));
  const first = decoder((input, path) => (input === 0 ? itself.decodeAt(input, path) : spy.decodeAt(input, path)));
  assert.throws(() => list(first).decode([0, 1]), stoppedAt(Path.of(0)));
  assert.throws(() => dict(first).decode({ a: 0, b: 1 }), stoppedAt(Path.of("a")));
  // `strict` reads the members after its inner decoder fails; after a stop it reads none.
  assert.throws(() => object(field("a", stops)).strict().decode({ a: 1, unknown: 2 }), stoppedAt(Path.of("a")));
  assert.equal(later, 0);
});

test("carries no depth from one child or candidate to the next", () => {
  const tree = treeOf(string());
  // Two children, each 128 lazy decoders deep.
  assert.equal(tree.decode({ name: "root", children: [chain(127), chain(127)] }).issues, undefined);
  // A first candidate that fails 128 deep, then a second as deep.
  const read = oneOf(treeOf(int()), tree).decode(chain(128));
  assert.equal(read.issues, undefined);
});

test("counts a decode begun from the root within a run as a run of its own", () => {
  let nested: unknown = 1;
  for (let i = 0; i < 300; i += 1) {
    nested = [nested];
  }
  const fresh: Decoder<unknown> = lazy(() => decoder((input) => (Array.isArray(input) ? fresh.decode(input[0]) : ok(input))));
  assert.equal(fresh.decode(nested).issues, undefined);
  // The same recursion handing on the path it was given is one run, and stops.
  const handed: Decoder<unknown> = lazy(() => decoder((input, path) => (Array.isArray(input) ? handed.decodeAt(input[0], path.child(0)) : ok(input))));
  assert.throws(() => handed.decode(nested), (e) => e instanceof EvaluationLimitExceededError && e.path.segments().length === 128);

  // An issue and a stop keep their paths without the count, so a run begun at either goes 128 deep again.
  const deepest = treeOf(int()).decode(chain(128)).issues?.list.at(-1)?.path ?? Path.ROOT;
  assert.ok(deepest.equals(down(128).child("name")));
  assert.equal(treeOf(string()).decodeAt(chain(128), deepest).issues, undefined);
  let stop = Path.ROOT;
  try {
    treeOf(string()).decode(chain(129));
  } catch (e) {
    if (!(e instanceof EvaluationLimitExceededError)) throw e;
    stop = e.path;
  }
  assert.ok(stop.equals(down(129)));
  assert.equal(treeOf(string()).decodeAt(chain(128), stop).issues, undefined);
});

test("writes the path of the lazy decoder it did not enter as a line of a log writes a path", () => {
  assert.throws(() => itself.decodeAt(1, Path.of("a:b\nc\\d")), {
    name: "EvaluationLimitExceededError",
    message: String.raw`a run would go deeper than 128 lazy decoders at /a\u{3a}b\nc\\d`,
  });
  assert.throws(() => itself.decode(1), { message: "a run would go deeper than 128 lazy decoders at the root" });
});
