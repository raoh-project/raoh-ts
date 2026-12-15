// What holds what, read once.
//
// A value holds others, and those hold others again: a graph, in which a part held in many places
// is one vertex, and a value that holds itself is a cycle. What this library decides of a value by
// what it holds, whether it is in the model and how deep it nests, it decides from that graph read
// whole, from the innermost out, and never from the way it happened to walk there: a fact found
// along one path and kept for the value would be a fact of the path.

/** A strongly connected part of the graph: values each of which holds every other, or one value. */
export interface Component<V> {
  readonly members: readonly V[];
  /** Whether its members hold themselves: more than one, or one that holds itself. */
  readonly cyclic: boolean;
}

/**
 * The strongly connected parts of what `root` reaches, each after every part it reaches: Tarjan's
 * algorithm, walked with a stack of its own, so a graph however deep is read in time and space that
 * grow with its size. `edgesOf` is asked once for each value, where it is first reached, and gives
 * the values it holds that are still to be read.
 */
export function components<V>(root: V, edgesOf: (value: V) => readonly V[]): Component<V>[] {
  const out: Component<V>[] = [];
  const index = new Map<V, number>();
  const low = new Map<V, number>();
  const edges = new Map<V, readonly V[]>();
  const stack: V[] = [];
  const onStack = new Set<V>();
  const enter = (value: V): void => {
    index.set(value, index.size);
    low.set(value, index.size - 1);
    stack.push(value);
    onStack.add(value);
    edges.set(value, edgesOf(value));
  };
  enter(root);
  const walk: { value: V; next: number }[] = [{ value: root, next: 0 }];
  while (walk.length > 0) {
    const top = walk[walk.length - 1] as { value: V; next: number };
    const { value } = top;
    const from = edges.get(value) as readonly V[];
    if (top.next < from.length) {
      const child = from[top.next] as V;
      top.next += 1;
      if (!index.has(child)) {
        enter(child);
        walk.push({ value: child, next: 0 });
      } else if (onStack.has(child)) {
        low.set(value, Math.min(low.get(value) as number, index.get(child) as number));
      }
      continue;
    }
    walk.pop();
    const parent = walk[walk.length - 1];
    if (parent !== undefined) {
      low.set(parent.value, Math.min(low.get(parent.value) as number, low.get(value) as number));
    }
    if (low.get(value) === index.get(value)) {
      const members: V[] = [];
      let member: V;
      do {
        member = stack.pop() as V;
        onStack.delete(member);
        members.push(member);
      } while (member !== value);
      out.push({ members, cyclic: members.length > 1 || from.includes(value) });
    }
  }
  return out;
}
