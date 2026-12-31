// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LinkedMacs } from '@/lib/computers/types'
import type { EngineTrigger } from '@/lib/engine/types'

const createMessagesTriggerAction = vi.hoisted(() => vi.fn(async () => ({ success: true })))
const updateMessagesTriggerAction = vi.hoisted(() => vi.fn(async () => ({ success: true })))
const reads = vi.hoisted(() => ({ linkedMacs: vi.fn(), macChats: vi.fn() }))
vi.mock('@/app/api/_actions/messages-trigger.actions', () => ({ createMessagesTriggerAction, updateMessagesTriggerAction }))
vi.mock('@/app/api/_actions/agent-routines.actions', () => ({ deleteTriggerAction: vi.fn() }))
vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPart: () => reads.linkedMacs(), readBootPartFor: (_part: string, id: string) => reads.macChats(id) }))
vi.mock('motion/react', async original => (await import('@/test/motion-mock')).motionMock({ original: await original<object>() }))
vi.mock('@/components/agent/RunModelField', () => {
    const run = { pick: { connectionId: null, model: null }, setPick: () => {}, providerFor: () => null }
    return { RunModelField: () => null, useRunModel: () => run }
})
vi.mock('@/components/agent/TaskNotifyField', () => ({ TaskNotifyField: () => null }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => 'No' }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { MessagesTriggerEditor } = await import('./MessagesTriggerEditor')

const STUDIO: LinkedMacs['macs'][number] = { id: 'mac1', name: 'Studio', manageable: true }
const JORDAN = { id: 'chat-1', name: 'Jordan', group: false, handle: 'jordan@example.com' }
const LAUNCH = { id: 'chat-2', name: 'Launch', group: true }
const TRIGGER = { slug: 'imessage', name: 'iMessage', enabled: true, body: 'Answer.', connectionId: null, model: null, smartRoute: null, messages: { computerId: 'mac1', chats: [{ id: 'chat-1', name: 'Jordan', group: false }] } } as unknown as EngineTrigger

let container: HTMLDivElement
let root: Root
const onDone = vi.fn()
const shown = () => container.textContent ?? ''
const row = (name: string) => [...container.querySelectorAll<HTMLElement>('[role="radio"], [role="button"], button')].find(each => each.textContent?.includes(name))!
const click = (name: string) => act(async () => row(name).click())
const button = (name: string) => [...container.querySelectorAll('button')].find(each => each.textContent === name)!
const write = (text: string) =>
    act(async () => {
        const field = container.querySelector('textarea')!
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
        field.dispatchEvent(new Event('input', { bubbles: true }))
    })
const open = (trigger?: EngineTrigger) => act(async () => root.render(h(MessagesTriggerEditor, { agentId: 'scout', trigger, onDone, onBack: () => {} })))

function linked(macs: LinkedMacs['macs'], state = 'ready') {
    reads.linkedMacs.mockResolvedValue({ open: true, macs, engineTooOld: false })
    reads.macChats.mockResolvedValue({ state, chats: state === 'ready' ? [JORDAN, LAUNCH] : [] })
}

beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('a new iMessage trigger', () => {
    it('starts on any new message, or on the conversations picked', async () => {
        linked([STUDIO])
        await open()
        await write('Answer them.')
        await click('Chosen conversations')
        expect(button('Create trigger').disabled).toBe(true)
        await click('Launch')
        await click('Create trigger')
        expect(createMessagesTriggerAction).toHaveBeenCalledExactlyOnceWith('scout', { messages: { computerId: 'mac1', chats: [LAUNCH] }, body: 'Answer them.' })
        expect(onDone).toHaveBeenCalledOnce()

        await click('Any new message')
        await click('Create trigger')
        expect(createMessagesTriggerAction).toHaveBeenLastCalledWith('scout', { messages: { computerId: 'mac1', chats: null }, body: 'Answer them.' })
    })

    it.each([
        ['offline', 'Studio is offline'],
        ['off', 'Messages is off on Studio'],
        ['update', 'Rerun needs an update on Studio'],
        ['paused', 'Rerun is paused on Studio'],
        ['permission', "Studio can't read Messages"],
    ])('says what is in the way while the Mac is %s, and creates nothing', async (state, title) => {
        linked([STUDIO], state)
        await open()
        await write('Answer them.')
        expect(shown()).toContain(title)
        expect(button('Create trigger').disabled).toBe(true)
    })

    it('asks for a Mac when nobody linked one the person manages', async () => {
        linked([{ ...STUDIO, manageable: false }])
        await open()
        expect(shown()).toContain('No Mac linked')
        expect(reads.macChats).not.toHaveBeenCalled()
    })
})

describe('an iMessage trigger already there', () => {
    it('keeps its conversations while its Mac is offline', async () => {
        linked([STUDIO], 'offline')
        await open(TRIGGER)
        expect(shown()).toContain('Jordan')
        await write('Answer in French.')
        await click('Save changes')
        expect(updateMessagesTriggerAction).toHaveBeenCalledExactlyOnceWith('scout', 'imessage', expect.objectContaining({ messages: TRIGGER.messages, body: 'Answer in French.' }))
    })

    it('shows on the Mac of someone else without reading its conversations nor changing', async () => {
        linked([{ ...STUDIO, manageable: false }])
        await open(TRIGGER)
        expect(shown()).toContain('Jordan')
        expect(reads.macChats).not.toHaveBeenCalled()
        expect(button('Save changes').disabled).toBe(true)
    })

    it('never says its Mac is unlinked to someone whose role does not use computers', async () => {
        reads.linkedMacs.mockResolvedValue({ open: false, macs: [], engineTooOld: false })
        await open(TRIGGER)
        expect(shown()).toContain('Jordan')
        expect(shown()).not.toContain('This Mac is no longer linked')
        expect(reads.macChats).not.toHaveBeenCalled()
        expect(button('Save changes').disabled).toBe(true)
    })

    it('moves to another Mac once its own is unlinked', async () => {
        linked([{ ...STUDIO, id: 'mac2' }])
        await open(TRIGGER)
        expect(shown()).toContain('This Mac is no longer linked')
        expect(button('Save changes').disabled).toBe(true)
    })
})
