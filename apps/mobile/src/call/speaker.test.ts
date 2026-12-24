import type { AudioPlayer } from 'expo-audio'

import type { LineEvents } from './speaker'
import { Speaker } from './speaker'

type Status = { playing?: boolean; didJustFinish?: boolean; currentTime?: number; duration?: number }
type FakePlayer = { play: jest.Mock; pause: jest.Mock; remove: jest.Mock; seekTo: jest.Mock; addListener: jest.Mock; emit: (status: Status) => void }

const mockPlayers: FakePlayer[] = []

function mockCreatePlayer(): FakePlayer {
    let listener: ((status: Status) => void) | null = null
    const player: FakePlayer = {
        play: jest.fn(),
        pause: jest.fn(),
        remove: jest.fn(),
        seekTo: jest.fn(async () => {}),
        addListener: jest.fn((_event: string, callback: (status: Status) => void) => {
            listener = callback
            return { remove: () => (listener = null) }
        }),
        emit: status => listener?.({ currentTime: 0, duration: 1, ...status }),
    }
    mockPlayers.push(player)
    return player
}

jest.mock('expo-audio', () => ({ createAudioPlayer: () => mockCreatePlayer() }))
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => {}), getAvailableVoicesAsync: jest.fn(async () => []) }))

const events = (): LineEvents => ({ onSaying: jest.fn(), onWords: jest.fn(), onIdle: jest.fn(), onLevel: jest.fn() })

function newLine() {
    const speaker = new Speaker('en-US', text => ({ uri: `https://hub.test/${encodeURIComponent(text)}` }))
    return speaker.line(false, events())
}

function newAcknowledgement() {
    const player = mockCreatePlayer()
    return { player, ack: { text: 'Hmm.', player: player as unknown as AudioPlayer } }
}

async function settle() {
    for (let tick = 0; tick < 5; tick += 1) await Promise.resolve()
}

beforeEach(() => {
    jest.useFakeTimers()
    mockPlayers.length = 0
})

afterEach(() => {
    jest.useRealTimers()
})

describe("a call's acknowledgement", () => {
    it('is silenced when it has not started in time, before the answer plays', async () => {
        const line = newLine()
        const { player, ack } = newAcknowledgement()
        expect(line.acknowledge(ack)).toBe(true)
        await settle()
        jest.advanceTimersByTime(3000)
        line.say('Here is the answer.')
        const answer = mockPlayers.at(-1)!
        expect(answer.play).toHaveBeenCalled()
        expect(player.pause).toHaveBeenCalled()
        expect(player.pause.mock.invocationCallOrder[0]).toBeLessThan(answer.play.mock.invocationCallOrder[0]!)
    })

    it('stops when the line closes', async () => {
        const line = newLine()
        const { player, ack } = newAcknowledgement()
        line.acknowledge(ack)
        await settle()
        player.emit({ playing: true })
        line.close()
        expect(player.pause).toHaveBeenCalled()
        expect(player.remove).not.toHaveBeenCalled()
    })

    it("leaves the next turn's acknowledgement alone once its own line is closed", async () => {
        const { player, ack } = newAcknowledgement()
        const first = newLine()
        first.acknowledge(ack)
        await settle()
        first.close()
        player.pause.mockClear()
        jest.advanceTimersByTime(1000)
        newLine().acknowledge(ack)
        await settle()
        player.emit({ playing: true })
        jest.advanceTimersByTime(2000)
        expect(player.pause).not.toHaveBeenCalled()
    })

    it('does not start when the line closes before it is ready to play', async () => {
        const line = newLine()
        const { player, ack } = newAcknowledgement()
        line.acknowledge(ack)
        line.close()
        await settle()
        expect(player.play).not.toHaveBeenCalled()
    })

    it('lets the answer play after it once it has finished', async () => {
        const line = newLine()
        const { player, ack } = newAcknowledgement()
        line.acknowledge(ack)
        await settle()
        player.emit({ playing: true })
        player.emit({ playing: false, didJustFinish: true })
        line.say('Here is the answer.')
        expect(mockPlayers.at(-1)!.play).toHaveBeenCalled()
        expect(player.pause).not.toHaveBeenCalled()
    })
})
