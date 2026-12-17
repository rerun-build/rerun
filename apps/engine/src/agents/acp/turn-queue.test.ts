import { describe, expect, it } from 'vitest'
import { asTurnOf, takeTurn } from './turn-queue.js'

const tick = () => new Promise(resolve => setTimeout(resolve, 10))

describe('one turn at a time on a connection', () => {
    it('lets the next turn start once the one before ends, in the order they asked', async () => {
        const order: string[] = []
        const first = await takeTurn('cnx-order')
        const second = takeTurn('cnx-order').then(release => (order.push('second'), release))
        const third = takeTurn('cnx-order').then(release => (order.push('third'), release))
        await tick()
        expect(order).toEqual([])
        first()
        ;(await second)()
        ;(await third)()
        expect(order).toEqual(['second', 'third'])
    })

    it('leaves another connection free', async () => {
        const held = await takeTurn('cnx-a')
        const other = await takeTurn('cnx-b')
        other()
        held()
    })

    it('stops waiting for a run stopped before its turn came, and lets the next one through', async () => {
        const held = await takeTurn('cnx-stop')
        const stopped = new AbortController()
        const waiting = takeTurn('cnx-stop', stopped.signal)
        const after = takeTurn('cnx-stop')
        stopped.abort(new Error('stopped'))
        await expect(waiting).rejects.toThrow('stopped')
        held()
        ;(await after)()
    })

    it('releases once, however often it is called', async () => {
        const held = await takeTurn('cnx-twice')
        const next = takeTurn('cnx-twice')
        held()
        held()
        const release = await next
        let third = false
        const waiting = takeTurn('cnx-twice').then(r => ((third = true), r))
        await tick()
        expect(third).toBe(false)
        release()
        ;(await waiting)()
    })

    it('never makes a call of the turn wait for the turn itself', async () => {
        const held = await takeTurn('cnx-nested')
        const nested = await asTurnOf('cnx-nested', () => takeTurn('cnx-nested'))
        nested()
        held()
    })
})
