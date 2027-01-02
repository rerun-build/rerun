import { expect, it } from 'vitest'

import { forgetLastKnown, lastKnown } from './last-known'

it('keeps the keys written last, up to its limit', () => {
    const memory = lastKnown<number>(2)
    memory.keep('a', 1)
    memory.keep('b', 2)
    memory.keep('a', 3)
    memory.keep('c', 4)
    expect([memory.get('a'), memory.get('b'), memory.get('c')]).toEqual([3, undefined, 4])
})

it('drops one key, or everything every screen kept', () => {
    const threads = lastKnown<string>(5)
    const messages = lastKnown<string>(5)
    threads.keep('a', 'one')
    threads.keep('b', 'two')
    messages.keep('a', 'three')
    threads.drop('a')
    expect([threads.get('a'), threads.get('b')]).toEqual([undefined, 'two'])

    forgetLastKnown()
    expect([threads.get('b'), messages.get('a')]).toEqual([undefined, undefined])
})
