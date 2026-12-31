// "Claude", then "Claude 2": the first name none of `taken` holds. `ignoreCase`: "pipeline" takes "Pipeline".
// `keyOf`: what two names are compared by, when it is not the name itself (the slug they are filed under).
export function freeName(base: string, taken: readonly string[], { ignoreCase = false, keyOf = name => (ignoreCase ? name.toLowerCase() : name) }: { ignoreCase?: boolean; keyOf?: (name: string) => string } = {}): string {
    const held = new Set(taken.map(keyOf))
    if (!held.has(keyOf(base))) return base
    let n = 2
    while (held.has(keyOf(`${base} ${n}`))) n++
    return `${base} ${n}`
}
