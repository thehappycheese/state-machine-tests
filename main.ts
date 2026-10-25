import { deep_slice, set_deep_slice } from "./slice.ts";

export type ChildActors = Map<
    string,
    { reducer: Reducer<unknown, unknown, unknown>, slice: string[] }
>

export type ReducerContext<AllStates, AllEvents> = {
    enqueue_event: (event: AllEvents) => void;
    spawn: (id: string, reducer: Reducer<unknown, unknown, unknown>, slice: string[]) => void;
};

export type Reducer<InputState, Event, AllStates, AllEvents = never> = (
    { state, event, ctx }: {
        state: InputState,
        event: Event,
        ctx: ReducerContext<AllStates, AllEvents>
    }
) => AllStates;

type ReducerEntries<
    State extends { type: string },
    Event extends { type: string },
    AllStates extends { type: string } = State  // default = the full union
> = State extends State
    ? Event extends Event
    ? { [K in `${State["type"]}:${Event["type"]}`]: Reducer<State, Event, AllStates> }
    : never
    : never;

type UnionToIntersection<U> =
    (U extends any ? (x: U) => void : never) extends (x: infer I) => void ? I : never;

export type ReducerMap<
    State extends { type: string },
    Event extends { type: string }
> = Partial<UnionToIntersection<ReducerEntries<State, Event, State>>>;


export function define_reducer<State extends { type: string }, Event extends { type: string }>(
    { state_types, event_types, reducer_map }: {
        state_types: State,
        event_types: Event,
        reducer_map: ReducerMap<State, Event>
    }
): (state: State, event: Event) => State {
    const children: ChildActors = new Map();
    return (state, event) => {
        const event_queue: Event[] = [event];
        let updated_state = { ...state };
        while (event_queue.length > 0) {
            const current_event = event_queue.pop()!;

            const ctx: ReducerContext<State, Event> = {
                enqueue_event: (event: Event) => event_queue.unshift(event),
                spawn: (id, reducer, slice) => {
                    if (children.has(id)) throw new Error(`Child with id ${id} already exists`);
                    children.set(id, { reducer, slice });
                }
            }

            const tuple = `${updated_state.type}:${current_event.type}` as keyof typeof reducer_map;
            const handler = reducer_map[tuple];
            if (handler) {
                updated_state = (handler as Reducer<State, Event, State>)({
                    state: updated_state,
                    event: current_event,
                    ctx
                });
            }

            // Allow children to handle the event after the parent
            for (const [id, { reducer, slice }] of children.entries()) {
                updated_state = set_deep_slice(
                    updated_state,
                    slice,
                    reducer(deep_slice(updated_state, slice), current_event),
                )
            }
        }

        return updated_state;
    };
}

