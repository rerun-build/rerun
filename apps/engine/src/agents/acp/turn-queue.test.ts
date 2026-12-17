import { describe, expect, it } from 'vitest'
import { asTurnOf, takeTurn } from './turn-queue.js'

const tick = () => new Promise(resolve => setTimeout(resolve, 10))

describe('one turn at a time on a connection', () => {
    it('lets the next turn start once the one before ends, in the order they asked', async () => {
        const order: string[] = []
        const first = await takeTurn('cnx-order')
        const second = takeTurn('cnx-order').then(turn => (order.push('second'), turn))
        const third = takeTurn('cnx-order').then(turn => (order.push('third'), turn))
        await tick()
        expect(order).toEqual([])
        first.release()
        ;(await second).release()
        ;(await third).release()
        expect(order).toEqual(['second', 'third'])
    })

    it('leaves another connection free', async () => {
        const held = await takeTurn('cnx-a')
        const other = await takeTurn('cnx-b')
        other.release()
        held.release()
    })

    it('stops waiting for a run stopped before its turn came, and lets the next one through', async () => {
        const held = await takeTurn('cnx-stop')
        const stopped = new AbortController()
        const waiting = takeTurn('cnx-stop', stopped.signal)
        const after = takeTurn('cnx-stop')
        stopped.abort(new Error('stopped'))
        await expect(waiting).rejects.toThrow('stopped')
        held.release()
        ;(await after).release()
    })

    it('releases once, however often it is called', async () => {
        const held = await takeTurn('cnx-twice')
        const next = takeTurn('cnx-twice')
        held.release()
        held.release()
        const turn = await next
        let third = false
        const waiting = takeTurn('cnx-twice').then(t => ((third = true), t))
        await tick()
        expect(third).toBe(false)
        turn.release()
        ;(await waiting).release()
    })

    it('never makes a call of the turn wait for the turn itself', async () => {
        const held = await takeTurn('cnx-nested')
        const nested = await asTurnOf(held, () => takeTurn('cnx-nested'))
        nested.release()
        held.release()
    })

    it('runs the calls a turn started one after the other, the way a delegation starts its sub-coworkers', async () => {
        const held = await takeTurn('cnx-delegate')
        const order: string[] = []
        const first = await asTurnOf(held, () => takeTurn('cnx-delegate'))
        const second = asTurnOf(held, () => takeTurn('cnx-delegate')).then(turn => (order.push('second'), turn))
        await tick()
        expect(order).toEqual([])
        first.release()
        ;(await second).release()
        expect(order).toEqual(['second'])
        held.release()
    })

    it('gives a call of a call a queue of its own, under the call that started it', async () => {
        const held = await takeTurn('cnx-deep')
        const child = await asTurnOf(held, () => takeTurn('cnx-deep'))
        const grandchild = await asTurnOf(child, () => takeTurn('cnx-deep'))
        grandchild.release()
        child.release()
        held.release()
    })

    it('sends what a turn left running behind it to the queue of everyone once the turn is over', async () => {
        const over = await takeTurn('cnx-over')
        over.release()
        const other = await takeTurn('cnx-over')
        let started = false
        const leftover = asTurnOf(over, () => takeTurn('cnx-over')).then(turn => ((started = true), turn))
        await tick()
        expect(started).toBe(false)
        other.release()
        ;(await leftover).release()
    })

    it('stops waiting in the queue of a turn too', async () => {
        const held = await takeTurn('cnx-sub-stop')
        const first = await asTurnOf(held, () => takeTurn('cnx-sub-stop'))
        const stopped = new AbortController()
        await expect(
            Promise.all([
                asTurnOf(held, () => takeTurn('cnx-sub-stop', stopped.signal)),
                Promise.resolve().then(() => stopped.abort(new Error('stopped'))),
            ])
        ).rejects.toThrow('stopped')
        first.release()
        const next = await asTurnOf(held, () => takeTurn('cnx-sub-stop'))
        next.release()
        held.release()
    })
})
