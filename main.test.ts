import { define_reducer } from "./main.ts";

export type User = Record<PropertyKey, never>;


const light_reducer = define_reducer({
    state_types: {} as { type: "on" } | { type: "off" },
    event_types: {} as { type: "flip" },
    reducer_map: {
        "off:flip": ({ state, event }) => ({ type: "on" }),
        "on:flip": ({ state, event }) => ({ type: "off" }),
    }
});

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