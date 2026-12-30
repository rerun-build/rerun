// "Claude", then "Claude 2": the first name none of `taken` holds. `ignoreCase`: "pipeline" takes "Pipeline".
export function freeName(base: string, taken: readonly string[], { ignoreCase = false }: { ignoreCase?: boolean } = {}): string {
    const keyOf = (name: string) => (ignoreCase ? name.toLowerCase() : name)
    const held = new Set(taken.map(keyOf))
    if (!held.has(keyOf(base))) return base
    let n = 2
    while (held.has(keyOf(`${base} ${n}`))) n++
    return `${base} ${n}`
}
