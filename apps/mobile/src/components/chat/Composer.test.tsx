import { MAX_RECORDING_MS } from '@rerun/contracts'
import { act, cleanup, fireEvent, render as renderBare, screen } from '@testing-library/react-native'
import { createRef, type ComponentProps, type ReactElement } from 'react'
import { Platform, StyleSheet } from 'react-native'

import { AttachPanelProvider } from './attach/AttachPanelProvider'
import { Composer, type ComposerHandle } from './Composer'

type Listener = () => void
type FakeComposerModule = { listeners: Set<Listener>; addListener: (name: string, listener: Listener) => { remove: () => void } }

// Built inside the factory: `./Composer` is imported, and reads the module, before this file's own
// constants exist.
jest.mock('expo', () => {
    const actual = jest.requireActual('expo')
    const listeners = new Set<Listener>()
    const composerModule: FakeComposerModule = {
        listeners,
        addListener: (name, listener) => {
            if (name === 'onHardwareReturn') listeners.add(listener)
            return { remove: () => listeners.delete(listener) }
        },
    }
    return { ...actual, fakeComposerModule: composerModule, requireOptionalNativeModule: (name: string) => (name === 'ComposerPaste' ? composerModule : actual.requireOptionalNativeModule(name)) }
})

// How long the recorder says it has been recording, for the countdown and the cap.
let mockElapsedMs = 0
jest.mock('expo-audio', () => ({
    RecordingPresets: { HIGH_QUALITY: {} },
    requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
    setAudioModeAsync: jest.fn(async () => {}),
    useAudioRecorder: () => ({ uri: 'file:///recording.m4a', record: jest.fn(), stop: jest.fn(async () => {}), prepareToRecordAsync: jest.fn(async () => {}), getStatus: () => ({ metering: -20, durationMillis: mockElapsedMs }) }),
    useAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => {}), remove: jest.fn() }),
    useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0, isLoaded: false }),
}))

jest.mock('expo-router', () => ({ useFocusEffect: () => {} }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, G: () => null, Circle: () => null, Rect: () => null }))

const mockComposerModule = jest.requireMock<{ fakeComposerModule: FakeComposerModule }>('expo').fakeComposerModule
const pressHardwareReturn = () => mockComposerModule.listeners.forEach(listener => listener())

const render = (ui: ReactElement) => renderBare(ui, { wrapper: AttachPanelProvider })

const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

describeOnIos('Composer on an iPad hardware keyboard', () => {
    afterEach(() => mockComposerModule.listeners.clear())

    const renderComposer = async (value: string) => {
        const onSend = jest.fn()
        const onChangeText = jest.fn()
        await render(<Composer value={value} onChangeText={onChangeText} onSend={onSend} onStop={() => {}} running={false} placeholder="Message Pulse" skills={[{ slug: 'weekly-report', name: 'Weekly report', description: '' }]} mentionAgents={[{ id: 'pulse', name: 'Pulse', handle: 'pulse' }]} />)
        return { onSend, onChangeText }
    }

    it('sends the message on Return', async () => {
        const { onSend } = await renderComposer('Hello')
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
        pressHardwareReturn()
        expect(onSend).toHaveBeenCalledTimes(1)
    })

    it('sends nothing from an empty composer', async () => {
        const { onSend } = await renderComposer('')
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
        pressHardwareReturn()
        expect(onSend).not.toHaveBeenCalled()
    })

    it('leaves Return to the composer being typed in, not to its neighbours in the pager', async () => {
        const { onSend } = await renderComposer('Hello')
        pressHardwareReturn()
        expect(mockComposerModule.listeners.size).toBe(0)
        expect(onSend).not.toHaveBeenCalled()
    })

    it.each([
        ['/rep', '/weekly-report '],
        ['@pu', '@pulse '],
    ])('picks the first suggestion of the open menu on %s, as the web does, and sends nothing', async (typed, written) => {
        const { onSend, onChangeText } = await renderComposer(typed)
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
        pressHardwareReturn()
        expect(onChangeText).toHaveBeenCalledWith(written)
        expect(onSend).not.toHaveBeenCalled()
    })

    it('sends a slash that matches no skill, the menu having nothing to pick', async () => {
        const { onSend, onChangeText } = await renderComposer('/zzz')
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
        pressHardwareReturn()
        expect(onSend).toHaveBeenCalledTimes(1)
        expect(onChangeText).not.toHaveBeenCalled()
    })
})

// Emptied by a send, the field must not keep the height of the lines it held.
describeOnIos('the composer field height', () => {
    const composer = (value: string) => <Composer value={value} onChangeText={() => {}} onSend={() => {}} onStop={() => {}} running={false} placeholder="Message Pulse" />
    const heightOf = () => StyleSheet.flatten(screen.getByTestId('composer-input').props.style).height

    it('goes back to one line once a long message is sent', async () => {
        const { rerender } = await render(composer('First line\nSecond line\nThird line'))
        expect(heightOf()).toBeUndefined()
        await rerender(composer(''))
        expect(heightOf()).toBeGreaterThan(0)
    })
})

// The tap on Send makes iOS apply the correction waiting on the last word: the text it writes back into
// the field, after the send emptied it, must not come back as a draft to send twice (RER-1825).
describeOnIos('the correction iOS applies after a send', () => {
    afterEach(() => {
        jest.restoreAllMocks()
        mockComposerModule.listeners.clear()
    })

    // As measured on iOS: the corrected text comes back in the same instant as the send, before the
    // emptied draft is drawn. Text the person types comes once the field is empty (`emptied`).
    const sendThenType = async (sent: string, written: string, { via = 'button', afterMs = 0, emptied = false }: { via?: 'button' | 'return'; afterMs?: number; emptied?: boolean } = {}) => {
        const onSend = jest.fn()
        const onChangeText = jest.fn()
        const composer = (value: string) => <Composer value={value} onChangeText={onChangeText} onSend={onSend} onStop={() => {}} running={false} placeholder="Message Pulse" />
        const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
        const { rerender } = await render(composer(sent))
        if (via === 'button') await fireEvent.press(screen.getByLabelText('Send'))
        else {
            await fireEvent(screen.getByTestId('composer-input'), 'focus')
            pressHardwareReturn()
        }
        if (emptied) await rerender(composer(''))
        now.mockReturnValue(1_000_000 + afterMs)
        await fireEvent.changeText(screen.getByTestId('composer-input'), written)
        return { onSend, onChangeText }
    }

    it.each([
        ['Are you able to connect to my mac', 'Are you able to connect to my Mac'],
        ['I think teh', 'I think the'],
        ['ok dont', "ok don't"],
        ['I think alot', 'I think a lot'],
        ['see you omw', 'see you On my way!'],
        ['teh', 'the'],
        ['Sorrel india changed', 'Sorrel India changed'],
    ])('keeps the field empty when "%s" comes back as "%s"', async (sent, corrected) => {
        const { onSend, onChangeText } = await sendThenType(sent, corrected)
        expect(onSend).toHaveBeenCalledTimes(1)
        expect(onChangeText).not.toHaveBeenCalled()
    })

    it('does the same after a hardware Return', async () => {
        const { onSend, onChangeText } = await sendThenType('Are you able to connect to my mac', 'Are you able to connect to my Mac', { via: 'return' })
        expect(onSend).toHaveBeenCalledTimes(1)
        expect(onChangeText).not.toHaveBeenCalled()
    })

    it('keeps what the person types right after sending', async () => {
        const { onChangeText } = await sendThenType('Are you able to connect to my mac', 'T', { emptied: true })
        expect(onChangeText).toHaveBeenCalledWith('T')
    })

    it('drops only the first change after a send, then takes the typing again', async () => {
        const { onChangeText } = await sendThenType('I think teh', 'I think the', { emptied: true })
        expect(onChangeText).not.toHaveBeenCalled()
        await fireEvent.changeText(screen.getByTestId('composer-input'), 'I think the plan')
        expect(onChangeText).toHaveBeenCalledWith('I think the plan')
    })

    it('keeps the same text typed again once the moment has passed', async () => {
        const { onChangeText } = await sendThenType('I think teh', 'I think the', { afterMs: 1500 })
        expect(onChangeText).toHaveBeenCalledWith('I think the')
    })

    // The app puts another text in the field: the draft held while a message was rewritten, or that message (RER-1947).
    const replaceThenType = async (left: string, next: string, written: string, { drawn }: { drawn: boolean }) => {
        const onChangeText = jest.fn()
        const handle = createRef<ComposerHandle>()
        const composer = (value: string) => <Composer ref={handle} value={value} onChangeText={onChangeText} onSend={() => {}} onStop={() => {}} running={false} placeholder="Message Pulse" />
        jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
        const { rerender } = await render(composer(left))
        await act(async () => handle.current?.dropCorrection(next))
        if (drawn) await rerender(composer(next))
        await fireEvent.changeText(screen.getByTestId('composer-input'), written)
        return onChangeText
    }

    it.each([
        ['Sorrel india changed', 'my draft kilo', 'Sorrel India changed'],
        ['teh', 'my draft', 'the'],
        ['Sorrel india changed', '', 'Sorrel India changed'],
    ])('keeps the text put in place of "%s" (%s) when it comes back as "%s"', async (left, next, corrected) => {
        expect(await replaceThenType(left, next, corrected, { drawn: false })).not.toHaveBeenCalled()
        await cleanup()
        expect(await replaceThenType(left, next, corrected, { drawn: next !== '' })).not.toHaveBeenCalled()
    })

    it.each(['my draft kilos', 'my draft kil'])('keeps what the person types at once over the text put in place: "%s"', async typed => {
        expect(await replaceThenType('Sorrel india changed', 'my draft kilo', typed, { drawn: true })).toHaveBeenCalledWith(typed)
    })

    it.each(['button', 'return'] as const)('keeps the first letter typed right after a one-word message sent with the %s', async via => {
        const { onChangeText } = await sendThenType('ok', 'g', { via, afterMs: 100, emptied: true })
        expect(onChangeText).toHaveBeenCalledWith('g')
    })
})

describeOnIos('Composer mention menu', () => {
    const renderComposer = async (value: string, props: Partial<ComponentProps<typeof Composer>> = {}) => {
        await render(<Composer value={value} onChangeText={() => {}} onSend={() => {}} onStop={() => {}} running={false} placeholder="Message Pulse" mentionAgents={[{ id: 'pulse', name: 'Pulse', handle: 'pulse' }]} skills={[]} {...props} />)
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
    }

    it('says what a symbol does above its suggestions', async () => {
        await renderComposer('@')
        expect(screen.getByText('Bring a coworker into this conversation')).toBeTruthy()
        expect(screen.getByText('Pulse')).toBeTruthy()
    })

    it('says so when a bare symbol has nothing to offer', async () => {
        await renderComposer('/')
        expect(screen.getByText('Run a saved how-to your coworker knows')).toBeTruthy()
        expect(screen.getByText('This coworker has no skill yet')).toBeTruthy()
    })

    it('stays shut on a hashtag that names no computer', async () => {
        await renderComposer('#marketing')
        expect(screen.queryByText('Let your coworker work on a linked computer')).toBeNull()
    })

    it('does not claim there is no skill while the list is not read', async () => {
        await renderComposer('/', { skills: null })
        expect(screen.getByText('Run a saved how-to your coworker knows')).toBeTruthy()
        expect(screen.queryByText('This coworker has no skill yet')).toBeNull()
    })

    it('leaves / as plain text in a composer without skills, like the Chief of Staff', async () => {
        await renderComposer('/', { triggers: ['@', '#'] })
        expect(screen.queryByText('Run a saved how-to your coworker knows')).toBeNull()
    })
})

// The chip sits in the footer of the composer once it opens up, as a draft opens it.
describeOnIos('the model chip', () => {
    const withModel = (model: ComponentProps<typeof Composer>['model']) => render(<Composer value="Hello" onChangeText={() => {}} onSend={() => {}} onStop={() => {}} running={false} placeholder="Message Pulse" model={model} onOpenModel={() => {}} />)

    const session = { name: 'Session', usedPercent: 42.4, reset: 'resets in 2h', kind: 'session' as const }
    const weekly = { name: 'Weekly', usedPercent: 81, reset: null, kind: 'weekly' as const }

    it("reads the subscription's usage out with the model, as the web pill does", async () => {
        await withModel({ id: 'opus', label: 'Opus', provider: 'claude', usage: { inner: 42.4, outer: 81, windows: [session, weekly] } })
        expect(screen.getByLabelText('Model, Opus, Session: 42% used and Weekly: 81% used')).toBeTruthy()
    })

    // Hermes has no Intl.ListFormat: the chip threw on it and closed the app in every chat (RER-992).
    it('reads the usage out on an engine without Intl.ListFormat, as Hermes', async () => {
        const listFormat = Intl.ListFormat
        Reflect.deleteProperty(Intl, 'ListFormat')
        try {
            await withModel({ id: 'opus', label: 'Opus', provider: 'claude', usage: { inner: 42.4, outer: 81, windows: [session, weekly] } })
            expect(screen.getByLabelText('Model, Opus, Session: 42% used, Weekly: 81% used')).toBeTruthy()
        } finally {
            Object.defineProperty(Intl, 'ListFormat', { value: listFormat, writable: true, configurable: true })
        }
    })

    it('names the model alone while no usage is known', async () => {
        await withModel({ id: 'opus', label: 'Opus', provider: 'claude' })
        expect(screen.getByLabelText('Model, Opus')).toBeTruthy()
    })
})

describeOnIos('Composer while a turn runs', () => {
    const voice = { transcribe: async () => '', send: async () => {} }
    const renderRunning = (side?: { mode: boolean; enter: () => void }) =>
        render(<Composer value="" onChangeText={() => {}} onSend={() => {}} onStop={() => {}} running placeholder="Message Pulse" voice={voice} side={side} />)

    it('keeps Stop alone for a message', async () => {
        await renderRunning({ mode: false, enter: () => {} })
        expect(screen.getByLabelText('Stop')).toBeTruthy()
        expect(screen.queryByLabelText('Record a voice message')).toBeNull()
    })

    it('lets a question on the side be spoken beside Stop', async () => {
        await renderRunning({ mode: true, enter: () => {} })
        expect(screen.getByLabelText('Stop')).toBeTruthy()
        expect(screen.getByLabelText('Record a voice message')).toBeTruthy()
    })
})

describeOnIos('while the files of a message are on their way', () => {
    afterEach(() => mockComposerModule.listeners.clear())

    const brief = { uri: 'file:///cache/brief.pdf', name: 'brief.pdf', mimeType: 'application/pdf' }
    const voice = { transcribe: async () => '', send: async () => {} }
    const renderSending = async (running: boolean) => {
        const onSend = jest.fn()
        await render(<Composer value="" onChangeText={() => {}} attachments={[brief]} onSend={onSend} onStop={() => {}} running={running} sending placeholder="Message Pulse" voice={voice} />)
        return onSend
    }

    it('shows send busy, alone: no stop for a run that is not there, no voice message to send the files twice', async () => {
        await renderSending(false)
        expect(screen.getByLabelText('Send')).toBeBusy()
        expect(screen.queryByLabelText('Stop')).toBeNull()
        expect(screen.queryByLabelText('Record a voice message')).toBeNull()
    })

    it('keeps stop next to it while a run goes on', async () => {
        await renderSending(true)
        expect(screen.getByLabelText('Send')).toBeBusy()
        expect(screen.getByLabelText('Stop')).toBeTruthy()
    })

    it('takes no second send from the hardware Return', async () => {
        const onSend = await renderSending(false)
        await fireEvent(screen.getByTestId('composer-input'), 'focus')
        pressHardwareReturn()
        expect(onSend).not.toHaveBeenCalled()
    })
})

describeOnIos('a voice message near the length cap (RER-1485)', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        mockElapsedMs = 0
    })
    afterEach(() => jest.useRealTimers())

    const recordFor = async (elapsedMs: number) => {
        const voice = { upload: jest.fn(async () => 'chat/voice.m4a'), transcribe: jest.fn(async () => 'a long story'), send: jest.fn(async () => {}) }
        await render(<Composer value="" onChangeText={() => {}} onSend={() => {}} onStop={() => {}} running={false} placeholder="Message Pulse" voice={voice} />)
        await fireEvent.press(screen.getByLabelText('Record a voice message'))
        await act(async () => {})
        mockElapsedMs = elapsedMs
        await act(async () => {
            jest.advanceTimersByTime(120)
        })
        return voice
    }

    it('counts down the last seconds', async () => {
        await recordFor(MAX_RECORDING_MS - 20_000)
        expect(screen.getByTestId('voice-clock')).toHaveTextContent('0:20')
    })

    it('stops at the cap and keeps send for the person to tap', async () => {
        const voice = await recordFor(MAX_RECORDING_MS)
        expect(voice.send).not.toHaveBeenCalled()
        expect(screen.getByTestId('voice-clock')).toHaveTextContent('5:00')
        expect(screen.getByLabelText('Recording stopped')).toBeTruthy()
        expect(screen.getByLabelText('Send the recording')).not.toBeBusy()
        expect(screen.getByLabelText('Discard recording')).toBeEnabled()
    })
})
