import { describe, expect, it } from 'vitest'

import { readPlayerMessage } from './player-message'

const said = (info: object) => readPlayerMessage(JSON.stringify({ event: 'infoDelivery', info }))

describe('readPlayerMessage', () => {
    it('says when the video plays, and how far it is', () => {
        expect(said({ playerState: 1, currentTime: 30, duration: 120 })).toEqual({ playing: true, percent: 25 })
        expect(said({ progressState: { current: 120.4, duration: 120 } })).toEqual({ playing: false, percent: 100 })
    })

    it('makes nothing of a message it does not know', () => {
        for (const data of ['', 'not json', '{"event":"onReady"}', null, { info: {} }]) expect(readPlayerMessage(data)).toEqual({ playing: false, percent: 0 })
        expect(said({ currentTime: 3 })).toEqual({ playing: false, percent: 0 })
    })
})
