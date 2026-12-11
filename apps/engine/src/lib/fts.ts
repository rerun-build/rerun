// Unicode-aware on purpose: the brain of a French company is written in French, and stripping
// everything outside a-z would turn "procédure" into "proc dure".
export function matchTerms(query: string): string[] {
    const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    return [...new Set(terms.filter(t => t.length > 1))]
}

// Every term is quoted, so a hyphen, a star or a quote the person typed is never read as FTS5 syntax.
export function toMatchQuery(query: string): string {
    return matchTerms(query)
        .map(t => `"${t}"`)
        .join(' OR ')
}
