// The name of a copy: short enough to be saved, and one nothing else has. `say(name, 2)` names the second copy.
export function freeCopyName(name: string, taken: string[], max: number, say: (name: string, count: number) => string): string {
    const used = new Set(taken.map(other => other.toLowerCase()))
    for (let count = 1; ; count += 1) {
        const over = say(name, count).length - max
        const copy = say(over > 0 ? name.slice(0, -over).trimEnd() : name, count)
        if (!used.has(copy.toLowerCase())) return copy
    }
}
