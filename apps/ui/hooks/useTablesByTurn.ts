import { tableRefsByTurn, type TableRef } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useMemo, useState } from 'react'

const NO_TABLES: TableRef[] = []

const sameRefs = (a: readonly TableRef[], b: readonly TableRef[] | undefined) =>
    b?.length === a.length && b.every((ref, i) => ref.table === a[i].table && ref.scope === a[i].scope && ref.action === a[i].action)

const sameTables = (a: Map<string, TableRef[]>, b: Map<string, TableRef[]>) => a.size === b.size && [...a].every(([id, refs]) => sameRefs(refs, b.get(id)))

/** The tables each turn touched, under every message of it, kept the same from one draw to the next while they do not change. */
export function useTablesByTurn(messages: readonly UIMessage[]): Map<string, TableRef[]> {
    const computed = useMemo(() => tableRefsByTurn(messages as Parameters<typeof tableRefsByTurn>[0]), [messages])
    const [held, setHeld] = useState(computed)
    const same = held === computed || sameTables(held, computed)
    if (!same) setHeld(computed)
    return same ? held : computed
}

/** The same list from one draw to the next while its tables do not change: each streamed chunk rebuilds the parts, and a new list would parse the reply's markdown again. */
export function useStableTableRefs(refs: TableRef[]): TableRef[] {
    const next = refs.length ? refs : NO_TABLES
    const [held, setHeld] = useState(next)
    const same = held === next || sameRefs(held, next)
    if (!same) setHeld(next)
    return same ? held : next
}
