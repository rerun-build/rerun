import { describe, expect, it } from 'vitest'

import { latestSaves } from './latest-saves.js'

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (err: unknown) => void
    const promise = new Promise<T>((ok, ko) => ((resolve = ok), (reject = ko)))
    return { promise, resolve, reject }
}

describe('saves where only the newest counts', () => {
    it('sends them one after the other and tells the older ones they were superseded', async () => {
        const save = latestSaves()
        const sent: string[] = []
        const first = deferred<string>()
        const a = save(() => (sent.push('a'), first.promise))
        const b = save(async () => (sent.push('b'), 'b'))
        await Promise.resolve()
        expect(sent).toEqual(['a'])
        first.resolve('a')
        expect(await a).toEqual({ superseded: true })
        expect(await b).toEqual({ superseded: false, value: 'b' })
        expect(sent).toEqual(['a', 'b'])
    })

    it('lets a superseded failure go and still sends the next one', async () => {
        const save = latestSaves()
        const a = save(() => Promise.reject(new Error('down')))
        const b = save(async () => 'b')
        expect(await a).toEqual({ superseded: true })
        expect(await b).toEqual({ superseded: false, value: 'b' })
    })

    it('throws when the newest one fails', async () => {
        const save = latestSaves()
        await expect(save(() => Promise.reject(new Error('down')))).rejects.toThrow('down')
        expect(await save(async () => 'after')).toEqual({ superseded: false, value: 'after' })
    })
})
