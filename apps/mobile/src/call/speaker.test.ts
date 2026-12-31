import type { AudioPlayer } from 'expo-audio'
import * as Speech from 'expo-speech'

import type { LineEvents } from './speaker'
import { Speaker } from './speaker'

type Status = { playing?: boolean; didJustFinish?: boolean; currentTime?: number; duration?: number; error?: string }
type FakePlayer = { play: jest.Mock; pause: jest.Mock; remove: jest.Mock; seekTo: jest.Mock; addListener: jest.Mock; emit: (status: Status) => void }

const mockPlayers: FakePlayer[] = []

function mockCreatePlayer(): FakePlayer {
    const listeners = new Set<(status: Status) => void>()
    const player: FakePlayer = {
        play: jest.fn(),
        pause: jest.fn(),
        remove: jest.fn(),
        seekTo: jest.fn(async () => {}),
        addListener: jest.fn((_event: string, callback: (status: Status) => void) => {
            listeners.add(callback)
            return { remove: () => listeners.delete(callback) }
        }),
        emit: status => [...listeners].forEach(listener => listener({ currentTime: 0, duration: 1, ...status })),
    }
    mockPlayers.push(player)
    return player
}

jest.mock('expo-audio', () => ({ createAudioPlayer: () => mockCreatePlayer() }))
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => {}), getAvailableVoicesAsync: jest.fn(async () => []) }))

const events = (): LineEvents => ({ onSaying: jest.fn(), onWords: jest.fn(), onIdle: jest.fn(), onLevel: jest.fn() })

const newSpeaker = () => new Speaker('en-US', text => ({ uri: `https://hub.test/${encodeURIComponent(text)}` }))
const newLine = () => newSpeaker().line(false, events())
const saidOnPhone = () => jest.mocked(Speech.speak).mock.calls.map(([sentence]) => sentence)
const phoneFinishes = () => jest.mocked(Speech.speak).mock.calls.at(-1)![1]!.onDone!()

function newAcknowledgement() {
    const player = mockCreatePlayer()
    return { player, ack: { text: 'Hmm.', player: player as unknown as AudioPlayer } }
}

async function settle() {
    for (let tick = 0; tick < 5; tick += 1) await Promise.resolve()
}

beforeEach(() => {
    jest.useFakeTimers()
    jest.mocked(Speech.speak).mockClear()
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

describe('a sentence the hub never reads', () => {
    it('is said by the phone as soon as its clip fails', () => {
        newLine().say('One.')
        mockPlayers[0]!.emit({ error: 'HTTP 400' })
        expect(saidOnPhone()).toEqual(['One.'])
        jest.advanceTimersByTime(4000)
        expect(saidOnPhone()).toEqual(['One.'])
    })

    it('is said by the phone without a silence when its clip failed before its turn', () => {
        const speaker = newSpeaker()
        const line = speaker.line(false, events())
        for (const sentence of ['One.', 'Two.', 'Three.']) line.say(sentence)
        mockPlayers[1]!.emit({ error: 'HTTP 400' })
        mockPlayers[0]!.emit({ error: 'HTTP 400' })
        expect(saidOnPhone()).toEqual(['One.'])
        phoneFinishes()
        expect(saidOnPhone()).toEqual(['One.', 'Two.'])
        expect(mockPlayers[1]!.play).not.toHaveBeenCalled()
        expect(mockPlayers[1]!.remove).toHaveBeenCalled()
        expect(speaker.hubLost).toBe(true)
        phoneFinishes()
        expect(saidOnPhone()).toEqual(['One.', 'Two.', 'Three.'])
    })

    it('leaves the rest of the call to the phone after two in a row, the clips already asked for included', async () => {
        const speaker = newSpeaker()
        await speaker.prepare(['Hmm.'])
        expect(speaker.nextAck()).not.toBeNull()
        const line = speaker.line(false, events())
        mockPlayers.length = 0
        for (const sentence of ['One.', 'Two.', 'Three.']) line.say(sentence)
        mockPlayers[0]!.emit({ error: 'HTTP 400' })
        phoneFinishes()
        jest.advanceTimersByTime(4000)
        phoneFinishes()
        expect(saidOnPhone()).toEqual(['One.', 'Two.', 'Three.'])
        expect(mockPlayers[2]!.play).not.toHaveBeenCalled()
        expect(mockPlayers[2]!.remove).toHaveBeenCalled()
        phoneFinishes()
        speaker.line(false, events()).say('Four.')
        expect(saidOnPhone().at(-1)).toBe('Four.')
        expect(mockPlayers).toHaveLength(3)
        expect(speaker.nextAck()).toBeNull()
    })

    it('keeps the hub when the next one plays', () => {
        const speaker = newSpeaker()
        const line = speaker.line(false, events())
        for (const sentence of ['One.', 'Two.', 'Three.']) line.say(sentence)
        mockPlayers[0]!.emit({ error: 'HTTP 500' })
        phoneFinishes()
        mockPlayers[1]!.emit({ playing: true })
        mockPlayers[1]!.emit({ didJustFinish: true })
        mockPlayers[2]!.emit({ error: 'HTTP 500' })
        expect(speaker.hubLost).toBe(false)
    })

    it('does not count when the caller cut it before it started', () => {
        const speaker = newSpeaker()
        for (const sentence of ['One.', 'Two.']) {
            const line = speaker.line(false, events())
            line.say(sentence)
            line.close()
        }
        jest.advanceTimersByTime(4000)
        expect(speaker.hubLost).toBe(false)
        expect(saidOnPhone()).toEqual([])
    })
})
