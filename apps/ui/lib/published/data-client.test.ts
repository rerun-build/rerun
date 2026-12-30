import { afterEach, describe, expect, it, vi } from 'vitest'
import { injectDataClient } from './data-client'

type DataClient = { rows: (table: string) => Promise<unknown>; watch: (table: string, onRows: (page: unknown) => void) => () => void }

// Runs the injected script against a fake page, its timers in our hands.
function loadDataClient(answer = () => Response.json({ columns: [], rows: [], total: 0 }), schedule?: typeof setTimeout) {
    const script = injectDataClient('').replace(/^<script>/, '').replace(/<\/script>$/, '')
    const timers: (() => void)[] = []
    const page: { rerun?: { data: DataClient } } = {}
    const fetch = vi.fn(async () => answer())
    const setTimeout = schedule ?? ((run: () => void) => timers.push(run))
    new Function('window', 'document', 'fetch', 'setTimeout', 'clearTimeout', 'console', script)(page, { hidden: false }, fetch, setTimeout, () => {}, { warn: () => {} })
    return { data: page.rerun!.data, timers, fetch }
}

describe('rerun.data.watch', () => {
    it('keeps reading after the page callback throws', async () => {
        const { data, timers, fetch } = loadDataClient()
        let renders = 0
        data.watch('clients', () => {
            renders++
            throw new Error('render failed')
        })
        await vi.waitFor(() => expect(timers).toHaveLength(1))
        timers.shift()!()
        await vi.waitFor(() => expect(renders).toBe(2))
        expect(fetch).toHaveBeenCalledTimes(2)
        await vi.waitFor(() => expect(timers).toHaveLength(1))
    })
})

describe('a page over its limit of reads', () => {
    afterEach(() => vi.useRealTimers())

    const refusal = (body: object) => () => Response.json({ error: 'Too many reads from this page.', ...body }, { status: 429 })

    it('waits a second past the delay, and gives up after three waits with the delay in the error', async () => {
        vi.useFakeTimers()
        const { data, fetch } = loadDataClient(refusal({ retryAfter: 60 }), setTimeout)
        const read = expect(data.rows('clients')).rejects.toMatchObject({ message: 'Too many reads from this page.', status: 429, retryAfter: 60 })
        await vi.advanceTimersByTimeAsync(60_500)
        expect(fetch).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(122_500)
        await read
        expect(fetch).toHaveBeenCalledTimes(4)
    })

    it('fails at once when the refusal names no delay', async () => {
        const { data, fetch } = loadDataClient(refusal({}))
        await expect(data.rows('clients')).rejects.toMatchObject({ status: 429 })
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('no longer hands rows to a watch stopped while it waited', async () => {
        vi.useFakeTimers()
        let refused = false
        const { data, fetch } = loadDataClient(() => {
            if (refused) return Response.json({ columns: [], rows: [], total: 0 })
            refused = true
            return refusal({ retryAfter: 60 })()
        }, setTimeout)
        const onRows = vi.fn()
        const stop = data.watch('clients', onRows)
        await vi.advanceTimersByTimeAsync(1_000)
        stop()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(fetch).toHaveBeenCalledTimes(2)
        expect(onRows).not.toHaveBeenCalled()
    })
})

describe('injectDataClient', () => {
    it('goes first in the head, before any script of the page', () => {
        const out = injectDataClient('<!doctype html><html><head><title>x</title><script>rerun.data.rows("a")</script></head><body></body></html>')
        expect(out.indexOf('window.rerun.data=data')).toBeGreaterThan(out.indexOf('<head>'))
        expect(out.indexOf('window.rerun.data=data')).toBeLessThan(out.indexOf('<title>'))
    })

    it('goes after the html tag, or after the doctype, of a page with no head', () => {
        expect(injectDataClient('<html lang="en"><body></body></html>').startsWith('<html lang="en"><script>')).toBe(true)
        expect(injectDataClient('<!DOCTYPE html><p>hi</p>').startsWith('<!DOCTYPE html><script>')).toBe(true)
        expect(injectDataClient('<p>hi</p>').startsWith('<script>')).toBe(true)
    })

    it('only ever calls the page host', () => {
        const out = injectDataClient('')
        expect(out).toContain("var base='/__rerun/data/tables'")
        expect(out).toContain("credentials:'same-origin'")
    })
})
