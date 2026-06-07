export type DeepSlice<T, Path extends string[]> =
    Path extends [infer Head extends string, ...infer Tail extends string[]]
    ? Head extends keyof T
    ? DeepSlice<T[Head], Tail>
    : never
    : T;

export function deep_slice<T extends object, Path extends string[]>(
    state: T,
    path: Path
): DeepSlice<T, Path> {
    let result: any = state;
    for (const idx of path) {
        if (!(idx in result)) {
            throw new Error(
                `Could not slice ${idx} of ${path.join(".")} from ${JSON.stringify(state)}`
            );
        }
        result = result[idx];
    }
    return result;
}
export type DeepSet<T, Path extends string[], Value> =
  Path extends [infer Head extends string, ...infer Tail extends string[]]
    ? Head extends keyof T
      ? { [K in keyof T]: K extends Head ? DeepSet<T[K], Tail, Value> : T[K] }
      : never
    : Value;

export function set_deep_slice<T extends object, Path extends string[], Value extends DeepSlice<T, Path>>(
  state: T,
  path: Path,
  value: Value
): DeepSet<T, Path, Value> {
  if (path.length === 0) return value as any;

  const [head, ...tail] = path;
  
  if (!head || !(head in state)) {
    throw new Error(`Could not slice ${head} of ${path.join(".")} from ${JSON.stringify(state)}`);
  }

  return {
    ...state,
    [head]: tail.length === 0 ? value : set_deep_slice((state as any)[head], tail, value)
  } as any;
}
