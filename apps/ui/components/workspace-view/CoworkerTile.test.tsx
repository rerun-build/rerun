// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ThreadActivity } from '@rerun/contracts'

import type { InboxItem } from '@/hooks/useInboxItems'
import type { IsoAgent } from '@/lib/board/types'
import type { CoworkerPreview } from '@/stores/coworker-previews.store'

// The menu reads the Boxes from the board; the tile itself does not.
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: { spaces: never[] }) => unknown) => select({ spaces: [] }) }))
const access = vi.hoisted(() => ({ canManage: true }))
vi.mock('@/hooks/useNotificationPrefs', () => ({ useNotificationPrefs: () => ({ ruleOf: () => ({ mode: 'default', follow: true }), setCoworkerRule: vi.fn() }) }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => access.canManage, useRefusalOnAgent: () => (access.canManage ? null : 'box'), useSpaceIdsWhereCan: () => new Set() }))
vi.mock('@rerun/ui/inbox', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/ui/inbox')>()), CoworkerFace: ({ act }: { act: string }) => createElement('span', { 'data-act': act }) }))

const { CoworkerTile } = await import('@/components/workspace-view/CoworkerTile')
const { CoworkerGlanceProvider } = await import('@/components/coworker-glance/CoworkerGlance')

// happy-dom rejects the animation a menu leaves on when it folds away.
MotionGlobalConfig.skipAnimations = true

const agent = (patch: Partial<IsoAgent> = {}): IsoAgent => ({ id: 'a1', name: 'Scout', handle: 'scout', description: 'Finds leads', templateId: null, status: 'idle', position: { col: 1, row: 1 }, workspaceId: 7, spaceId: 's1', disabledAt: null, disabledReason: null, ...patch })
const preview = (patch: Partial<CoworkerPreview> = {}): CoworkerPreview => ({ sessionId: 's1', title: 'Q4 prospects', status: 'idle', updatedAt: new Date(Date.now() - 5 * 60_000).toISOString(), lastMessage: null, ...patch })

let container: HTMLDivElement
let root: Root
const onOpen = vi.fn()
const actions = { onNewConversation: vi.fn(), onOpenCard: vi.fn(), onRename: vi.fn(), onShare: vi.fn(), onDuplicate: vi.fn(), onMoveToBox: vi.fn(), onDelete: vi.fn(), onClearError: vi.fn() }

const WAITING = { id: 'session-1', agentId: 'a1', agentName: 'Scout', engineSessionId: null, status: 'awaiting_approval', title: 'Q4 prospects', message: 'Send the intro email?', updatedAt: new Date().toISOString() } as InboxItem
const glances = (items: InboxItem[]) => ({ itemsOf: () => items, onOpenItem: vi.fn(), onOpenChat: vi.fn() })
const withGlances = (tile: ReactElement, items: InboxItem[]) => <CoworkerGlanceProvider value={glances(items)}>{tile}</CoworkerGlanceProvider>

async function render(props: { agent?: IsoAgent; preview?: CoworkerPreview; selected?: boolean; unseen?: boolean; unseenCount?: number; size?: 'compact' | 'large'; glances?: boolean; waiting?: InboxItem[]; activity?: ThreadActivity }) {
    const tile = createElement(CoworkerTile, { agent: props.agent ?? agent(), preview: props.preview, viewerId: 'me', selected: props.selected ?? false, unseen: props.unseen ?? false, unseenCount: props.unseenCount, onOpen, actions, size: props.size, activity: props.activity })
    await act(async () => root.render(props.glances ? withGlances(tile, props.waiting ?? [WAITING]) : tile))
}

const text = () => container.textContent ?? ''
const lineOf = (content: string) => [...container.querySelectorAll('span')].findLast(span => span.textContent === content)
// The chip at the start of the line, for where it stands.
const chip = () => container.querySelector<HTMLElement>('button .rounded-md')
const nameOf = (name: string) => [...container.querySelectorAll('span')].find(span => span.textContent === name && span.className.includes('truncate'))
const openButton = () => container.querySelector<HTMLButtonElement>('button:not([aria-label^="More"])')

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onOpen.mockReset()
    actions.onDelete.mockReset()
    actions.onRename.mockReset()
    actions.onClearError.mockReset()
    access.canManage = true
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('CoworkerTile', () => {
    it('says what it does right now after its chip, in place of its conversation, then names it again', async () => {
        const working = { agent: agent({ status: 'working' }), preview: preview({ status: 'working' }) }
        await render({ ...working, activity: { act: 'writing', label: 'Writing' } })
        expect(chip()?.textContent).toBe('Working')
        expect(text()).toContain('Writing')
        expect(text()).not.toContain('Q4 prospects')

        await render(working)
        expect(text()).toContain('Q4 prospects')
        expect(text()).not.toContain('Writing')
    })

    it.each(['idle', 'waiting_human', 'error'] as const)('says nothing of what it did once it is %s', async status => {
        await render({ agent: agent({ status }), preview: preview(), activity: { act: 'writing', label: 'Writing' } })
        expect(text()).toContain('Q4 prospects')
        expect(text()).not.toContain('Writing')
    })

    it('shows the name, when it last spoke and its latest conversation', async () => {
        await render({ preview: preview() })
        expect(text()).toContain('Scout')
        expect(text()).toContain('5m')
        expect(lineOf('Q4 prospects')?.className).toContain('text-muted-foreground')
        expect(chip()).toBeNull()
        expect(nameOf('Scout')?.className).toContain('font-medium')
        expect(openButton()?.getAttribute('aria-label')).toBeNull()
    })

    it('shows the last message, "You:" only in front of the reader\'s own', async () => {
        await render({ preview: preview({ lastMessage: { text: 'Three new leads', from: 'agent', authorId: null } }) })
        expect(lineOf('Three new leads')).toBeDefined()
        await render({ preview: preview({ lastMessage: { text: 'Find leads', from: 'user', authorId: 'me' } }) })
        expect(lineOf('You: Find leads')).toBeDefined()
        await render({ preview: preview({ lastMessage: { text: 'Find leads', from: 'user', authorId: 'teammate' } }) })
        expect(lineOf('Find leads')).toBeDefined()
        expect(text()).not.toContain('You:')
    })

    it('falls back to the description, with no time, for a coworker nobody talked to', async () => {
        await render({})
        expect(lineOf('Finds leads')).toBeDefined()
        expect(text()).not.toMatch(/\d+m/)
    })

    it('gives a paused coworker no chip, draws it asleep and says it is paused, whatever it was doing', async () => {
        await render({ agent: agent({ disabledAt: '2026-11-01T00:00:00Z', status: 'waiting_human' }), preview: preview() })
        expect(chip()).toBeNull()
        expect(container.querySelector('[data-act="asleep"]')).not.toBeNull()
        expect(lineOf('Paused')?.className).toContain('text-muted-foreground')
        expect(nameOf('Scout')?.className).toContain('font-medium')
    })

    it('keeps a paused coworker asleep while a result of its waits to be opened', async () => {
        await render({ agent: agent({ disabledAt: '2026-11-01T00:00:00Z' }), preview: preview(), unseen: true, unseenCount: 1 })
        expect(container.querySelector('[data-act="asleep"]')).not.toBeNull()
    })

    it('starts the line of a coworker waiting for an answer with an orange "Your turn" chip, the detail muted, its name in bold', async () => {
        await render({ agent: agent({ status: 'waiting_human' }), preview: preview({ title: 'Approve the renewal' }) })
        expect(chip()?.textContent).toBe('Your turn')
        expect(chip()?.className).toContain('bg-attention/12')
        expect(lineOf('Approve the renewal')?.className).toContain('text-muted-foreground')
        expect(nameOf('Scout')?.className).toContain('font-semibold')
        expect(openButton()?.getAttribute('aria-label')).toBeNull()
        expect(openButton()?.textContent).toContain('Your turnApprove the renewal')
    })

    it('counts the runs nobody opened yet in a "Done" chip, then its last message', async () => {
        await render({ preview: preview({ lastMessage: { text: 'Three new leads', from: 'agent', authorId: null } }), unseen: true })
        expect(chip()?.textContent).toBe('Done 1')
        expect(chip()?.className).toContain('text-foreground')
        expect(lineOf('Three new leads')?.className).toContain('text-muted-foreground')
        expect(nameOf('Scout')?.className).toContain('font-semibold')
        await render({ preview: preview(), unseen: true, unseenCount: 12 })
        expect(chip()?.textContent).toBe('Done 12')
        await render({ preview: preview(), unseen: true, unseenCount: 168 })
        expect(chip()?.textContent).toBe('Done 99+')
    })

    it('lets a question win over an unseen result', async () => {
        await render({ agent: agent({ status: 'waiting_human' }), preview: preview(), unseen: true, unseenCount: 2 })
        expect(chip()?.textContent).toBe('Your turn')
        expect(text()).not.toContain('Done')
    })

    it('shows an unseen result on a coworker asleep or paused', async () => {
        await render({ agent: agent({ status: 'offline' }), preview: preview() })
        expect(chip()).toBeNull()
        await render({ agent: agent({ status: 'offline' }), preview: preview(), unseen: true })
        expect(chip()?.textContent).toBe('Done 1')
        await render({ agent: agent({ disabledAt: '2026-11-01T00:00:00Z' }), preview: preview(), unseen: true })
        expect(chip()?.textContent).toBe('Done 1')
    })

    it('starts the line of a coworker in error with a red "Error" chip, then the conversation it failed in', async () => {
        await render({ agent: agent({ status: 'error' }), preview: preview() })
        expect(chip()?.textContent).toBe('Error')
        expect(chip()?.className).toContain('bg-destructive/10')
        expect(lineOf('Q4 prospects')?.className).toContain('text-muted-foreground')
    })

    it('starts the line of a working coworker with a green chip and a live dot, an unseen result behind it', async () => {
        await render({ agent: agent({ status: 'working' }), preview: preview(), unseen: true })
        expect(chip()?.textContent).toBe('Working')
        expect(chip()?.querySelector('.bg-success.animate-ping')).not.toBeNull()
        expect(lineOf('Q4 prospects')?.className).toContain('text-muted-foreground')
        expect(nameOf('Scout')?.className).toContain('font-medium')
    })

    it('opens the coworker on a click and says which one is open', async () => {
        await render({ selected: true, preview: preview() })
        const open = container.querySelector<HTMLButtonElement>('button[aria-current="true"]')
        expect(open).not.toBeNull()
        await act(async () => open!.click())
        expect(onOpen).toHaveBeenCalledOnce()
    })

    it('offers its actions behind a button named after the coworker', async () => {
        await render({ preview: preview() })
        expect(container.querySelector('button[aria-label="More for Scout"]')).not.toBeNull()
    })

    it('deletes the coworker from its menu', async () => {
        await render({ preview: preview() })
        await openMoreMenu()
        const remove = menuItem('Delete')
        expect(remove?.getAttribute('data-variant')).toBe('destructive')
        await act(async () => remove!.click())
        expect(actions.onDelete).toHaveBeenCalledOnce()
    })

    // RER-918: one menu, the board's and the list's, with Rename.
    it('offers the same entries as the board, in its order', async () => {
        await render({ preview: preview() })
        await openMoreMenu()
        expect(menuItems()).toEqual(['New conversation', 'Coworker card', 'Mute Scout', 'Stop following its scheduled tasks', 'Rename', 'Share', 'Duplicate', 'Move to Box', 'Delete'])
    })

    it('renames the coworker from its menu', async () => {
        await render({ preview: preview() })
        await openMoreMenu()
        await act(async () => menuItem('Rename')!.click())
        expect(actions.onRename).toHaveBeenCalledOnce()
    })

    it('offers neither Rename nor Share for the Chief of Staff, whose name and sharing are not a person\'s', async () => {
        await render({ agent: agent({ kind: 'foreman' }), preview: preview() })
        await openMoreMenu()
        expect(menuItem('Rename')).toBeUndefined()
        expect(menuItem('Share')).toBeUndefined()
        expect(menuItem('Delete')).toBeUndefined()
    })

    it('keeps the deletion visible but disabled for someone who does not manage the Box', async () => {
        access.canManage = false
        await render({ preview: preview() })
        await openMoreMenu()
        expect(menuItem('Delete')?.hasAttribute('data-disabled')).toBe(true)
        expect(menuItem('Rename')?.hasAttribute('data-disabled')).toBe(true)
    })
})

describe('a coworker in error', () => {
    // RER-884: the mark stayed until a later run went fine, with nothing to clear it by hand.
    it('offers to clear the error from its menu', async () => {
        await render({ agent: agent({ status: 'error' }), preview: preview() })
        await openMoreMenu()
        await act(async () => menuItem('Clear the error')!.click())
        expect(actions.onClearError).toHaveBeenCalledOnce()
    })

    it('offers nothing to clear on a coworker that is not in error', async () => {
        await render({ preview: preview() })
        await openMoreMenu()
        expect(menuItem('Clear the error')).toBeUndefined()
    })

    // RER-1150: kept under the pointer, a tile opens its glance; the phone's list has no pointer.
    it('opens a glance on hover only inside a workspace that offers glances, never on the phone', async () => {
        const hoverTrigger = () => container.querySelector('[data-slot="hover-card-trigger"]')
        await render({ preview: preview() })
        expect(hoverTrigger()).toBeNull()
        await render({ preview: preview(), glances: true })
        expect(hoverTrigger()).not.toBeNull()
        await render({ preview: preview(), glances: true, size: 'large' })
        expect(hoverTrigger()).toBeNull()
    })

    // With nothing waiting on the reader, the glance would only repeat the tile's own line.
    it('opens no glance on a coworker with nothing waiting', async () => {
        await render({ preview: preview(), glances: true, waiting: [] })
        expect(container.querySelector('[data-slot="hover-card-trigger"]')).toBeNull()
    })

    // A menu handing the focus back to the tile, or a tap on a touch screen, focuses it without a pointer resting on it.
    it('never opens the glance on focus', async () => {
        await render({ preview: preview(), glances: true })
        await act(async () => openButton()!.focus())
        await act(async () => new Promise(resolve => setTimeout(resolve, 500)))
        expect(container.querySelector('[data-slot="hover-card-trigger"]')?.getAttribute('data-state')).toBe('closed')
        expect(document.querySelector('[data-slot="hover-card-content"]')).toBeNull()
    })

    it('offers nothing to clear on a paused coworker', async () => {
        await render({ agent: agent({ status: 'error', disabledAt: '2026-11-01T00:00:00Z' }), preview: preview() })
        await openMoreMenu()
        expect(menuItem('Clear the error')).toBeUndefined()
    })
})

async function openMoreMenu() {
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="More for Scout"]')!
    await act(async () => {
        trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
}

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(item => item.textContent)
const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === label)
