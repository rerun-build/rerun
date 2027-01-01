import { vi } from 'vitest'

/** Just enough of IndexedDB for the kept recordings: one store, still there when the module is loaded again. */
export function fakeRecordingsDb() {
    const rows = new Map<string, { id: string }>()
    const settle = <T>(request: { result?: T; onsuccess?: () => void; onupgradeneeded?: () => void }, result: T) => {
        request.result = result
        queueMicrotask(() => {
            request.onupgradeneeded?.()
            request.onsuccess?.()
        })
        return request
    }
    const store = {
        getAll: () => ({ result: [...rows.values()] }),
        put: (row: { id: string }) => ({ result: rows.set(row.id, { ...row }) }),
        delete: (id: string) => ({ result: void rows.delete(id) }),
    }
    const database = {
        createObjectStore: () => store,
        close: () => {},
        transaction: () => {
            const transaction: { objectStore: () => typeof store; oncomplete?: () => void } = { objectStore: () => store }
            setTimeout(() => transaction.oncomplete?.())
            return transaction
        },
    }
    const open = vi.fn(() => settle({}, database))
    vi.stubGlobal('indexedDB', { open })
    return { rows, open }
}
