import { define_reducer } from "./main.ts";
import { deep_slice, set_deep_slice } from "./slice.ts";

// dependency-free asserts so these run with no extra imports
function assertEquals(actual: unknown, expected: unknown, msg?: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`assertEquals failed${msg ? ` (${msg})` : ""}: got ${a}, expected ${e}`);
}
function assert(cond: boolean, msg?: string) {
  if (!cond) throw new Error(`assert failed${msg ? `: ${msg}` : ""}`);
}
const same = (a: unknown, b: unknown) => a === b;



const light_reducer = define_reducer({
    state_types: {} as { type: "on" } | { type: "off" },
    event_types: {} as { type: "flip" },
    reducer_map: {
        "off:flip": ({ state, event }) => ({ type: "on" }),
        "on:flip": ({ state, event }) => ({ type: "off" }),
    }
});
export type User = Record<PropertyKey, never>;
const reducer = define_reducer({
    state_types: {} as { type: "asleep" } | { type: "awake" } | { type: "logged_in", user: User, light: { type: "on" } | { type: "off" } },
    event_types: {} as { type: "wake" } | { type: "sleep" } | { type: "try_login" },
    reducer_map: {
        "asleep:wake": ({ state, event }) => ({ type: "awake" }),
        "awake:sleep":({state, event})=>({type:"asleep"}),
        "awake:try_login": ({ state, event, ctx }) => {
            if (Math.random() < 0.01) {
                // error case
                return { type: "awake" };
            } else {
                // after some fetch/login request
                ctx.spawn("light", light_reducer, ["light"])
                return { type: "logged_in", user: {}, light: { type: "off" } }
            }
        },
    }
});

Deno.test({
    name:"eh",
    fn(){
        let state:ReturnType<typeof reducer> = {type:"asleep"} as const;
        let test_events:Parameters<typeof reducer>[1][] = [
            {type:"wake"},
            {type:"try_login"},
            {type:"flip"},
            {type:"flip"},
            {type:"flip"},
        ]
        console.log("initial state", state)
        for(const test_event of test_events){
            console.log("=======");
            console.log("event", test_event);
            state = reducer(state, test_event);
            console.log("new state", state);
        }
    }
})




/**
 * BUG 1 — handler lookup uses the frozen original `state` and `event`
 * instead of `updated_state` / `current_event`. Surfaces as soon as a
 * handler enqueues a follow-up event of a different type.
 */
Deno.test({
  name: "BUG1: enqueued events are routed with the frozen original key",
  fn() {
    let step1_invocations = 0;
    let step2_invocations = 0;

    const r = define_reducer({
      state_types: {} as { type: "a" } | { type: "b" } | { type: "c" },
      event_types: {} as { type: "step1" } | { type: "step2" },
      reducer_map: {
        "a:step1": ({ event, ctx }) => {
          step1_invocations++;
          // guard the enqueue so the (buggy) re-firing doesn't loop forever
          if (event.type === "step1") ctx.enqueue_event({ type: "step2" });
          return { type: "b" };
        },
        "b:step2": () => {
          step2_invocations++;
          return { type: "c" };
        },
      },
    });

    const final = r({ type: "a" }, { type: "step1" });

    console.log("final state:", final);
    console.log("step1_invocations:", step1_invocations);
    console.log("step2_invocations:", step2_invocations);

    // A correct impl would route the queued step2 via "b:step2" and end at { type: "c" }.
    assertEquals(final, { type: "c" });   // would FAIL today
    assertEquals(step2_invocations, 1);   // would FAIL today
  },
});

const dummy_child = define_reducer({
  state_types: {} as { type: "c_on" } | { type: "c_off" },
  event_types: {} as { type: "toggle" } | { type: "go" },
  reducer_map: {
    "c_on:toggle": (_) => ({ type: "c_off" }),
    "c_off:toggle": (_) => ({ type: "c_on" }),
  },
});



/**
 * BUG 4 (limitation) — `children` is closure-scoped, so a child spawned
 * once keeps handling every later event forever, with no way to despawn.
 */
Deno.test({
  name: "BUG4: spawned children persist across calls forever",
  fn() {
    const r = define_reducer({
      state_types: {} as { type: "x"; child: { type: "c_on" } | { type: "c_off" } },
      event_types: {} as { type: "go" } | { type: "toggle" },
      reducer_map: {
        "x:go": ({ state, ctx }) => {
          ctx.spawn("child", dummy_child, ["child"]);
          return state;
        },
        // deliberately NO "x:toggle" parent handler
      },
    });

    // call 1: spawn the child (it ignores "go")
    let s = r({ type: "x", child: { type: "c_off" } }, { type: "go" });
    console.log("after go:", s);

    // we never send "go" again, yet the persisted child keeps toggling
    s = r(s, { type: "toggle" });
    console.log("after toggle #1:", s);
    assertEquals(s, { type: "x", child: { type: "c_on" } }, "persisted child handled toggle");

    s = r(s, { type: "toggle" });
    console.log("after toggle #2:", s);
    assertEquals(s, { type: "x", child: { type: "c_off" } });
  },
});


/* ==========================================================================
   PART 2 — deep_slice read behaviour
   ========================================================================== */

// EXPECTED PASS — reads the nested value at each depth.
Deno.test("deep_slice: reads at varying depth", () => {
  const state = { type: "root", a: { type: "a", b: { type: "b", v: 1 } } };
  assertEquals(deep_slice(state, ["a"]), { type: "a", b: { type: "b", v: 1 } });
  assertEquals(deep_slice(state, ["a", "b"]), { type: "b", v: 1 });
});

// EXPECTED FAIL (contract probe) — empty path should return the whole state.
Deno.test("deep_slice: empty path returns the root", () => {
  const state = { type: "root", x: 1 };
  assertEquals(deep_slice(state, []), state);
});

// EXPECTED FAIL (contract probe) — a missing key should be undefined, not a throw.
Deno.test("deep_slice: missing key yields undefined (no throw)", () => {
  const state = { type: "root" };
  let result: unknown, threw = false;
  try { result = deep_slice(state as any, ["nope"]); } catch { threw = true; }
  assert(!threw, "deep_slice threw on a missing key");
  assertEquals(result, undefined);
});

/* ==========================================================================
   PART 3 — set_deep_slice immutability + React-friendliness
   ========================================================================== */

// EXPECTED FAIL (or PASS) — set_deep_slice must not mutate its input.
Deno.test("set_deep_slice: input is not mutated", () => {
  const root = { type: "root", a: { type: "a", b: { type: "b", v: 1 } }, other: { k: 9 } };
  const snapshot = JSON.parse(JSON.stringify(root));
  const next = set_deep_slice(root, ["a", "b"], { type: "b", v: 2 });
  assertEquals(root, snapshot, "set_deep_slice mutated its input");
  assertEquals(deep_slice(next, ["a", "b"]), { type: "b", v: 2 });
});

// EXPECTED FAIL — the React contract: fresh refs along the whole path,
// shared refs for untouched siblings.
Deno.test("set_deep_slice: rewrites the entire spine, shares siblings", () => {
  const inner = { type: "b", v: 1 };
  const mid = { type: "a", b: inner };
  const root = { type: "root", a: mid, other: { type: "o", k: 9 } };

  const next = set_deep_slice(root, ["a", "b"], { type: "b", v: 2 }) as any;

  // changed path: every node must be a NEW reference
  assert(!same(next, root), "root reference was not bumped");
  assert(!same(next.a, mid), "intermediate 'a' reference was not bumped");
  assert(!same(next.a.b, inner), "leaf 'b' reference was not bumped");

  // untouched sibling: should be structurally SHARED
  assert(same(next.other, root.other), "unrelated 'other' should be the same reference");
});

// EXPECTED FAIL — the same problem surfacing through the reducer. A nested
// child update must yield new refs for every ancestor, and must not corrupt
// the prior state snapshot.
Deno.test("reducer + set_deep_slice: nested update is React-observable", () => {
  const app = define_reducer({
    state_types: {} as {
      type: "session";
      ui: { type: "ui"; light: { type: "on" } | { type: "off" } };
    },
    event_types: {} as { type: "boot" } | { type: "flip" },
    reducer_map: {
      "session:boot": ({ state, ctx }) => { ctx.spawn("light", light_reducer, ["ui", "light"]); return state; },
    },
  });

  const before = app(
    { type: "session", ui: { type: "ui", light: { type: "off" } } },
    { type: "boot" },
  ) as any;

  const beforeUi = before.ui;
  const beforeLeaf = JSON.stringify(deep_slice(before, ["ui", "light"]));

  const after = app(before, { type: "flip" }) as any;

  // the leaf actually flipped
  assertEquals(deep_slice(after, ["ui", "light"]), { type: "on" });

  // prior snapshot must be untouched (purity)
  assertEquals(JSON.stringify(deep_slice(before, ["ui", "light"])), beforeLeaf,
    "computing `after` corrupted the previous `before` state");

  // React needs new refs all the way down the changed path
  assert(!same(after, before), "root ref not bumped");
  assert(!same(after.ui, beforeUi), "intermediate 'ui' ref not bumped — React won't re-render subtrees keyed on ui");
  assert(!same(after.ui.light, before.ui.light), "leaf 'light' ref not bumped");
});

/* ==========================================================================
   PART 4 — stale child / lifecycle (still open from before)
   ========================================================================== */

// EXPECTED FAIL — a child outlives the state shape it was spawned for.
// After logout the state has no `ui`, yet the persisted child still runs
// against ["ui","light"].
Deno.test("lifecycle: stale child must not run against a missing slice", () => {
  const app = define_reducer({
    state_types: {} as
      | { type: "logged_out" }
      | { type: "logged_in"; ui: { type: "ui"; light: { type: "on" } | { type: "off" } } },
    event_types: {} as { type: "login" } | { type: "logout" } | { type: "flip" },
    reducer_map: {
      "logged_out:login": ({ ctx }) => {
        ctx.spawn("light", light_reducer, ["ui", "light"]);
        return { type: "logged_in", ui: { type: "ui", light: { type: "off" } } };
      },
      "logged_in:logout": () => ({ type: "logged_out" }),
    },
  });

  let s: ReturnType<typeof app> = { type: "logged_out" };
  s = app(s, { type: "login" });
  s = app(s, { type: "logout" }); // state no longer has `ui`, child persists

  let threw = false;
  try { s = app(s, { type: "flip" }); } catch { threw = true; }

  assert(!threw, "stale child ran against a missing slice and threw");
  assertEquals(s, { type: "logged_out" }, "stale child corrupted the logged_out state");
});