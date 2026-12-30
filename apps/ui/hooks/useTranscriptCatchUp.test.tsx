// @vitest-environment happy-dom
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Tables } from '@/app/api/database.types'

import { sessionRows } from './useSessionRows'
import { useTranscriptCatchUp } from './useTranscriptCatchUp'

type Part = { type: string; text?: string; id?: string; data?: unknown; toolCallId?: string; toolName?: string; state?: string; input?: unknown; output?: unknown; errorText?: string }
type Message = { id: string; role: 'user' | 'assistant'; parts: Part[] }

const say = (id: string, role: Message['role'], text: string): Message => ({ id, role, parts: [{ type: 'text', text }] })
const onScreen = [say('u1', 'user', 'Render the teaser'), say('a1', 'assistant', 'It runs, I will tell you.')]
const woken = [...onScreen, say('u2', 'user', '<job_end computer="pc" job="j" state="succeeded">\nDone\n</job_end>'), say('a2', 'assistant', 'The teaser is ready.')]
const sentElsewhere = [...onScreen, say('u2', 'user', 'Also make a poster'), say('a2', 'assistant', 'Poster done.')]

// RER-467: a Codex coworker's stream that ended before its finish chunk, in the middle of a call to another coworker.
const asked = say('u1', 'user', 'Make the flyer changes')
const callCut: Message[] = [
    asked,
    {
        id: 'a1',
        role: 'assistant',
        parts: [
            { type: 'dynamic-tool', toolName: 'mcp__rerun__call_agent', toolCallId: 'item_42', state: 'input-available', input: { agent: 'selling_portal', wait: true } },
            { type: 'data-call-agent', id: 'call_43f5', data: { agentName: 'selling_portal', status: 'running', steps: 0 } },
        ],
    },
]
const callAnswered: Message[] = [asked, { id: 'a1', role: 'assistant', parts: [{ type: 'tool-call_agent', toolCallId: 'call_43f5', state: 'output-available', input: { agent: 'selling_portal' }, output: 'Patched and tested.' }, { type: 'text', text: 'The flyer changes are ready.' }] }]
const callStillRunning: Message[] = [asked, { id: 'a1', role: 'assistant', parts: [{ type: 'tool-call_agent', toolCallId: 'call_43f5', state: 'input-available', input: { agent: 'selling_portal' } }] }]
const answered = { type: 'tool-call_agent', toolCallId: 'call_43f5', state: 'output-available', input: { agent: 'selling_portal' }, output: 'Patched and tested.' }
const question = { type: 'tool-ask_user', toolName: 'ask_user', toolCallId: 'call_44a1', state: 'input-available', input: { question: 'Build a new APK?' } }
const callAsks: Message[] = [asked, { id: 'a1', role: 'assistant', parts: [answered, question] }]
const askingOnScreen: Message[] = [asked, { id: 'a1', role: 'assistant', parts: [answered, { ...question, type: 'dynamic-tool', toolName: 'mcp__rerun__ask_user' }] }]
// RER-1719: a run followed overnight in a tab whose Mac went to sleep. The stream ended between two
// steps, every call on screen answered, while the run went on for hours.
const askedOvernight = say('u1', 'user', 'Finish the video while I sleep')
const cutBetweenSteps: Message[] = [
    askedOvernight,
    {
        id: 'WPeKz9Aaij5b4N99',
        role: 'assistant',
        parts: [
            { type: 'text', text: 'On it.' },
            { type: 'dynamic-tool', toolName: 'Bash', toolCallId: 't1', state: 'output-available', input: {}, output: 'ok' },
            { type: 'text', text: 'The animations are queued and will take a while.' },
        ],
    },
]
const finishedOnTheEngine: Message[] = [
    askedOvernight,
    {
        id: 'engine-apye0j9o0hv6otpebssi9',
        role: 'assistant',
        parts: [
            { type: 'text', text: 'On it.' },
            { type: 'tool-Bash', toolCallId: 't1', state: 'output-available', input: {}, output: 'ok' },
            { type: 'text', text: 'The animations are queued and will take a while.' },
            { type: 'tool-Bash', toolCallId: 't2', state: 'output-available', input: {}, output: 'rendered' },
            { type: 'text', text: 'Morning. The video is finished and ready to watch.' },
        ],
    },
]
const callStopped: Message[] = [asked, { id: 'a1', role: 'assistant', parts: [{ type: 'tool-call_agent', toolCallId: 'call_43f5', state: 'output-error', input: { agent: 'selling_portal' }, errorText: 'Stopped by the user before the result came back.' }] }]

let root: Root | null = null

type Row = { id: string | null; enabled: boolean }
const sessionRow: Row = { id: 'session-1', enabled: true }

const updated = (id: string) => act(async () => sessionRows.update({ id } as Tables<'sessions'>))
const resynced = ({ firstJoin = false } = {}) => act(async () => sessionRows.resync({ firstJoin }))

type Props = { idle: boolean; messages: Message[]; fetchMessages: () => Promise<unknown[]>; row?: Row }

function Probe({ setMessages, ...props }: Props & { setMessages: (messages: Message[]) => void }) {
    useTranscriptCatchUp({ row: sessionRow, ...props, setMessages })
    return null
}

async function mount(props: Props) {
    const setMessages = vi.fn()
    let current = props
    const render = () => act(async () => root!.render(createElement(Probe, { ...current, setMessages })))
    root = createRoot(document.createElement('div'))
    await render()
    const rerender = (next: Partial<Props>) => {
        current = { ...current, ...next }
        return render()
    }
    return { rowUpdated: () => updated('session-1'), resynced, rerender, setMessages }
}

function deferred() {
    let resolve: (messages: unknown[]) => void = () => {}
    const promise = new Promise<unknown[]>(r => (resolve = r))
    return { promise, resolve }
}

afterEach(() => {
    act(() => root?.unmount())
    root = null
})

describe('useTranscriptCatchUp', () => {
    it('shows what a run this tab did not start added to the conversation', async () => {
        const { rowUpdated, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages: async () => woken })
        await rowUpdated()
        expect(setMessages).toHaveBeenCalledWith(woken)
    })

    it('shows a turn another device sent while this tab was hidden, once it comes back', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages: async () => sentElsewhere })
        await resynced()
        expect(setMessages).toHaveBeenCalledWith(sentElsewhere)
    })

    it('listens to the row of the conversation on screen, and to nothing without one', async () => {
        const fetchMessages = vi.fn(async () => onScreen)
        const { rerender } = await mount({ idle: true, messages: onScreen, fetchMessages })
        await updated('session-2')
        expect(fetchMessages).not.toHaveBeenCalled()
        await updated('session-1')
        expect(fetchMessages).toHaveBeenCalledTimes(1)
        await rerender({ row: { id: null, enabled: true } })
        await updated('session-1')
        await rerender({ row: { id: 'session-1', enabled: false } })
        await updated('session-1')
        await resynced()
        expect(fetchMessages).toHaveBeenCalledTimes(1)
    })

    it('reads nothing when the channel of the tab first joins: the conversation was read as it opened', async () => {
        const fetchMessages = vi.fn(async () => sentElsewhere)
        const { resynced, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages })
        await resynced({ firstJoin: true })
        expect(fetchMessages).not.toHaveBeenCalled()
        await resynced()
        expect(setMessages).toHaveBeenCalledWith(sentElsewhere)
    })

    // Strict mode runs every effect twice as a component mounts: that is not a chat coming back.
    it('reads nothing as the chat mounts, strict mode included', async () => {
        const fetchMessages = vi.fn(async () => sentElsewhere)
        root = createRoot(document.createElement('div'))
        await act(async () => root!.render(createElement(StrictMode, null, createElement(Probe, { idle: true, messages: onScreen, fetchMessages, setMessages: vi.fn() }))))
        expect(fetchMessages).not.toHaveBeenCalled()
    })

    it('reads a conversation again when its chat comes back on screen, not when another one opens in it', async () => {
        const fetchMessages = vi.fn(async () => sentElsewhere)
        const { rerender, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages })
        await rerender({ row: { id: 'session-1', enabled: false } })
        expect(fetchMessages).not.toHaveBeenCalled()
        await rerender({ row: { id: 'session-1', enabled: true } })
        expect(fetchMessages).toHaveBeenCalledTimes(1)
        expect(setMessages).toHaveBeenCalledWith(sentElsewhere)
        await rerender({ row: { id: 'session-2', enabled: true } })
        expect(fetchMessages).toHaveBeenCalledTimes(1)
    })

    it('reads once when the tab comes back while a read is in flight', async () => {
        const pending = deferred()
        const fetchMessages = vi.fn(() => pending.promise)
        const { resynced, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages })
        await resynced()
        await resynced()
        expect(fetchMessages).toHaveBeenCalledTimes(1)
        await act(async () => pending.resolve(sentElsewhere))
        expect(fetchMessages).toHaveBeenCalledTimes(1)
        expect(setMessages).toHaveBeenCalledWith(sentElsewhere)
    })

    it('reads the row again once, when it changed during a read', async () => {
        const first = deferred()
        const fetchMessages = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(woken)
        const { resynced, rowUpdated, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages })
        await resynced()
        await rowUpdated()
        await rowUpdated()
        await act(async () => first.resolve(onScreen))
        expect(fetchMessages).toHaveBeenCalledTimes(2)
        expect(setMessages).toHaveBeenCalledWith(woken)
    })

    it('counts turns, not messages: the screen may split an answer the transcript keeps whole', async () => {
        const split = [say('u1', 'user', 'Render the teaser'), say('a1', 'assistant', 'Starting.'), say('a1b', 'assistant', 'It runs, I will tell you.')]
        const merged = [say('u1', 'user', 'Render the teaser'), say('a1', 'assistant', 'Starting. It runs, I will tell you.'), say('u2', 'user', '<job_end computer="pc" job="j" state="succeeded">\nDone\n</job_end>'), say('a2', 'assistant', 'Ready.')]
        const { rowUpdated, setMessages } = await mount({ idle: true, messages: split.concat(say('a1c', 'assistant', '…')), fetchMessages: async () => merged })
        await rowUpdated()
        expect(setMessages).toHaveBeenCalledWith(merged)
    })

    it('leaves alone a tab that is sending or streaming its own run, even when it comes back', async () => {
        const fetchMessages = vi.fn(async () => woken)
        const { rowUpdated, resynced, setMessages } = await mount({ idle: false, messages: onScreen, fetchMessages })
        await rowUpdated()
        await resynced()
        expect(fetchMessages).not.toHaveBeenCalled()
        expect(setMessages).not.toHaveBeenCalled()
    })

    it('keeps the screen when the transcript holds nothing new, or lacks what is on screen', async () => {
        const same = await mount({ idle: true, messages: onScreen, fetchMessages: async () => onScreen })
        await same.resynced()
        expect(same.setMessages).not.toHaveBeenCalled()
        act(() => root?.unmount())
        const behind = await mount({ idle: true, messages: [...onScreen, say('u3', 'user', 'And the poster?')], fetchMessages: async () => [say('u1', 'user', 'x'), say('a1', 'assistant', 'y'), say('a9', 'assistant', 'z')] })
        await behind.rowUpdated()
        expect(behind.setMessages).not.toHaveBeenCalled()
    })

    it('puts back the end of a reply whose stream was cut, once the tab comes back', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: callCut, fetchMessages: async () => callAnswered })
        await resynced()
        expect(setMessages).toHaveBeenCalledWith(callAnswered)
    })

    it('reads the transcript back as soon as its own stream ends on a call left without its output', async () => {
        const fetchMessages = vi.fn(async () => callAnswered)
        const { rerender, setMessages } = await mount({ idle: false, messages: callCut, fetchMessages })
        await rerender({ idle: true })
        expect(fetchMessages).toHaveBeenCalledTimes(1)
        expect(setMessages).toHaveBeenCalledWith(callAnswered)
    })

    it('keeps a cut reply on screen while the transcript does not hold its end yet', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: callCut, fetchMessages: async () => callStillRunning })
        await resynced()
        expect(setMessages).not.toHaveBeenCalled()
    })

    it('puts back the question a cut reply ended on once its run was over', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: callCut, fetchMessages: async () => callAsks })
        await resynced()
        expect(setMessages).toHaveBeenCalledWith(callAsks)
    })

    it('leaves a question already on screen as it is, with whatever is being typed in it', async () => {
        const { rowUpdated, resynced, setMessages } = await mount({ idle: true, messages: askingOnScreen, fetchMessages: async () => callAsks })
        await rowUpdated()
        await resynced()
        expect(setMessages).not.toHaveBeenCalled()
    })

    it('shows a call the user stopped the way the conversation reads once reloaded', async () => {
        const { rowUpdated, setMessages } = await mount({ idle: true, messages: callCut, fetchMessages: async () => callStopped })
        await rowUpdated()
        expect(setMessages).toHaveBeenCalledWith(callStopped)
    })

    it('puts back the end of a reply whose stream ended between two steps, when the tab wakes up', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: cutBetweenSteps, fetchMessages: async () => finishedOnTheEngine })
        await resynced()
        expect(setMessages).toHaveBeenCalledWith(finishedOnTheEngine)
    })

    it('puts it back when the row of the conversation says the run ended', async () => {
        const { rowUpdated, setMessages } = await mount({ idle: true, messages: cutBetweenSteps, fetchMessages: async () => finishedOnTheEngine })
        await rowUpdated()
        expect(setMessages).toHaveBeenCalledWith(finishedOnTheEngine)
    })

    it('keeps a reply streamed whole, whose ids alone differ from the transcript', async () => {
        const { resynced, rowUpdated, setMessages } = await mount({ idle: true, messages: [askedOvernight, { ...finishedOnTheEngine[1], id: 'WPeKz9Aaij5b4N99' }], fetchMessages: async () => finishedOnTheEngine })
        await resynced()
        await rowUpdated()
        expect(setMessages).not.toHaveBeenCalled()
    })

    it('reads the transcript back once idle, when the tab came back while its own stream was still being chased', async () => {
        const fetchMessages = vi.fn(async () => finishedOnTheEngine)
        const { resynced, rerender, setMessages } = await mount({ idle: false, messages: cutBetweenSteps, fetchMessages })
        await resynced()
        expect(fetchMessages).not.toHaveBeenCalled()
        await rerender({ idle: true })
        expect(setMessages).toHaveBeenCalledWith(finishedOnTheEngine)
    })

    it('reads nothing more when its own run updated the row while it streamed', async () => {
        const fetchMessages = vi.fn(async () => callAnswered)
        const { rowUpdated, rerender } = await mount({ idle: false, messages: callAnswered, fetchMessages })
        await rowUpdated()
        await rerender({ idle: true })
        expect(fetchMessages).not.toHaveBeenCalled()
    })

    it('reads nothing more when its own stream ends on a whole reply', async () => {
        const fetchMessages = vi.fn(async () => callAnswered)
        const { rerender } = await mount({ idle: false, messages: callAnswered, fetchMessages })
        await rerender({ idle: true })
        expect(fetchMessages).not.toHaveBeenCalled()
    })

    it('shrugs off a transcript that cannot be read', async () => {
        const { resynced, setMessages } = await mount({ idle: true, messages: onScreen, fetchMessages: () => Promise.reject(new TypeError('Failed to fetch')) })
        await resynced()
        expect(setMessages).not.toHaveBeenCalled()
    })
})
