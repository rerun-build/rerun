// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isRefusal, useActionRead, type ActionRead } from '@/hooks/useActionRead'
import { RefusalError } from '@/hooks/useErrorText'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void }

function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((ok, ko) => {
        resolve = ok
        reject = ko
    })
    return { promise, resolve, reject }
}

let root: Root
let latest: ActionRead<string>
let reads: { key: string | null; answer: Deferred<string> }[]

function Probe({ readKey, onRender }: { readKey: string | null; onRender: (read: ActionRead<string>) => void }) {
    const read = useActionRead(readKey, () => {
        const answer = deferred<string>()
        reads.push({ key: readKey, answer })
        return answer.promise
    })
    onRender(read)
    return null
}

function render(readKey: string | null) {
    act(() =>
        root.render(
            createElement(Probe, {
                readKey,
                onRender: read => {
                    latest = read
                },
            }),
        ),
    )
}

async function settle(run: () => void) {
    await act(async () => {
        run()
        await Promise.resolve()
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    reads = []
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

describe('useActionRead', () => {
    it('reads nothing while the key is null', () => {
        render(null)
        expect(reads).toHaveLength(0)
        expect(latest).toMatchObject({ data: undefined, error: null, loading: false })
    })

    it('is loading until the read answers, then holds the answer', async () => {
        render('a')
        expect(latest).toMatchObject({ data: undefined, loading: true })
        await settle(() => reads[0].answer.resolve('rows of a'))
        expect(latest).toMatchObject({ data: 'rows of a', error: null, loading: false })
    })

    it('says a failed read, and reads again on retry', async () => {
        render('a')
        const failure = new Error('engine down')
        await settle(() => reads[0].answer.reject(failure))
        expect(latest).toMatchObject({ data: undefined, error: failure, loading: false })

        act(() => latest.retry())
        expect(reads).toHaveLength(2)
        expect(latest).toMatchObject({ error: null, loading: true })
        await settle(() => reads[1].answer.resolve('rows of a'))
        expect(latest).toMatchObject({ data: 'rows of a', error: null, loading: false })
    })

    it('keeps the last answer while a retry reads again', async () => {
        render('a')
        await settle(() => reads[0].answer.resolve('first'))
        act(() => latest.retry())
        expect(latest).toMatchObject({ data: 'first', loading: true })
        await settle(() => reads[1].answer.reject(new Error('gone')))
        expect(latest).toMatchObject({ data: 'first', loading: false })
        expect(latest.error).toBeInstanceOf(Error)
    })

    it('ignores the answer of a key that is no longer the current one', async () => {
        render('a')
        render('b')
        await settle(() => reads[0].answer.resolve('rows of a'))
        expect(latest).toMatchObject({ data: undefined, loading: true })
        await settle(() => reads[1].answer.resolve('rows of b'))
        expect(latest).toMatchObject({ data: 'rows of b', loading: false })
    })

    it('drops the answer of the previous key', async () => {
        render('a')
        await settle(() => reads[0].answer.resolve('rows of a'))
        render('b')
        expect(latest).toMatchObject({ data: undefined, loading: true })
    })

    it('changes what was read locally', async () => {
        render('a')
        await settle(() => reads[0].answer.resolve('rows'))
        act(() => latest.update(current => `${current} edited`))
        expect(latest.data).toBe('rows edited')
    })
})

describe('isRefusal', () => {
    it('is a refusal when the server named its reason: retrying gives the same answer', () => {
        expect(isRefusal(new RefusalError({ error: 'Only admins can see billing.', code: 'adminOnlyBilling' }))).toBe(true)
    })

    it('is not when a retry may go through: the network, an engine that does not answer, an unexpected error', () => {
        expect(isRefusal(new TypeError('Failed to fetch'))).toBe(false)
        expect(isRefusal(new RefusalError({ error: 'Could not reach the engine for this coworker.' }))).toBe(false)
        expect(isRefusal(new RefusalError({ error: 'connect ECONNREFUSED' }))).toBe(false)
        expect(isRefusal(null)).toBe(false)
    })

    it('reaches the screen as the error of the read', async () => {
        render('a')
        await settle(() => reads[0].answer.reject(new RefusalError({ error: 'Only admins can see billing.', code: 'adminOnlyBilling' })))
        expect(isRefusal(latest.error)).toBe(true)
    })
})
