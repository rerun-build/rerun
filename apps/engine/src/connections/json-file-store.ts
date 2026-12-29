import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { connectionsDir } from '../config/paths.js'

export type JsonFileStore<Value> = {
    read: () => Promise<Value>
    write: (next: Value) => Promise<Value>
    // A change of part of the value: read and written in the same turn, so two changes never start
    // from the same value and lose one another.
    update: (change: (current: Value) => Value) => Promise<Value>
    clear: () => Promise<void>
}

// A settings file of `connections/` read once and held: every write goes through its store. A missing
// or unreadable file reads as `empty`.
export function jsonFileStore<Value>(path: () => string, schema: { parse: (data: unknown) => Value }, empty: Value): JsonFileStore<Value> {
    let cached: Value | undefined
    // One write at a time: two sharing the temporary file could leave on disk a value other than the
    // one held in memory.
    let writing: Promise<unknown> = Promise.resolve()

    async function read(): Promise<Value> {
        if (cached !== undefined) return cached
        const target = path()
        if (!existsSync(target)) return (cached = empty)
        try {
            cached = schema.parse(JSON.parse(await readFile(target, 'utf8')))
        } catch {
            cached = empty
        }
        return cached
    }

    async function store(next: Value): Promise<Value> {
        await mkdir(connectionsDir(), { recursive: true })
        const target = path()
        const tmp = `${target}.tmp`
        await writeFile(tmp, `${JSON.stringify(next, null, 4)}\n`, 'utf8')
        await rename(tmp, target)
        cached = next
        return next
    }

    function queued(task: () => Promise<Value>): Promise<Value> {
        const done = writing.then(task)
        writing = done.catch(() => {})
        return done
    }

    const write = (next: Value) => queued(() => store(next))
    const update = (change: (current: Value) => Value) => queued(async () => store(change(await read())))

    async function clear(): Promise<void> {
        await rm(path(), { force: true })
        cached = empty
    }

    return { read, write, update, clear }
}
