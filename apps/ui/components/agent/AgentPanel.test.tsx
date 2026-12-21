// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A screen opened from the coworker's card grows over the thread, its header, the scrim and the card,
// all kept mounted underneath. Kept painted too, their blurred and faded layers ran a phone's GPU out of
// tiles: on Android Chrome the Apps screen showed holes, a black block and the card through it (RER-93).

type BoardState = {
    agents: { id: string; name: string; disabledAt: string | null }[]
    selectedAgentId: string | null
    selectAgent: (id: string | null) => void
    sessions: { id: string; agentId: string; status: string }[]
    agentFocusRequest: { agentId: string; surface: 'newThread' | 'card' } | null
    clearAgentFocus: () => void
    agentFileFocus: { agentId: string; path: string } | null
    agentDataFocus: null
}

const mocks = vi.hoisted(() => ({ board: null as unknown as BoardState, chatsAttention: null as number | null, screen: 'phone' as 'phone' | 'wide' }))

vi.mock('@/stores/board.store', () => ({
    useBoardStore: Object.assign((select: (state: BoardState) => unknown) => select(mocks.board), { getState: () => mocks.board }),
}))
vi.mock('@/stores/desktop.store', () => ({ useDesktopStore: (select: (state: { openDesktop: () => void }) => unknown) => select({ openDesktop: vi.fn() }) }))
vi.mock('@/components/layout/SidePanel', () => ({
    SidePanel: ({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) => createElement('div', { 'data-side-panel': true }, createElement('div', { 'data-side-panel-body': true }, children), aside),
}))
vi.mock('@/components/agent/AgentPanelChat', () => ({
    AgentPanelChat: ({ agentId, headerStart, headerEnd, chatsAttention }: { agentId: string; headerStart: React.ReactNode; headerEnd: React.ReactNode; chatsAttention: number }) => {
        mocks.chatsAttention = chatsAttention
        return createElement('div', { 'data-chat': agentId }, headerStart, headerEnd)
    },
}))
vi.mock('@/components/workspace-view/DetailsToggle', () => ({
    CardToggle: ({ label, onToggle }: { label: string; onToggle: () => void }) => createElement('button', { type: 'button', 'aria-label': label, onClick: onToggle }),
}))
vi.mock('@rerun/ui/inbox', () => ({ CoworkerFace: () => null }))
vi.mock('@/components/workspace-view/useDetailsOpen', () => ({ useDetailsBesideChat: () => mocks.screen === 'wide' }))
vi.mock('@rerun/ui/primitives/use-is-mobile', () => ({ useIsMobile: () => mocks.screen === 'phone' }))
vi.mock('@/components/agent/sheet/AgentCard', () => ({
    AgentCard: ({ onOpen }: { onOpen: (tab: string, from: HTMLElement, shape: string) => void }) =>
        createElement('div', { 'data-card': true }, createElement('button', { type: 'button', onClick: (event: React.MouseEvent<HTMLButtonElement>) => onOpen('services', event.currentTarget, 'tile') }, 'Apps')),
    CardDestinationGhost: () => null,
}))
vi.mock('@/components/agent/sheet/AgentView', () => ({
    AgentView: ({ onBack }: { onBack: () => void }) => createElement('div', { 'data-screen': true }, createElement('button', { type: 'button', onClick: onBack }, 'Back to the card')),
}))
vi.mock('@/components/agent/AgentLockedOverlay', () => ({ AgentLockedOverlay: () => null }))
vi.mock('@/components/desktop/AgentDesktopView', () => ({ AgentDesktopView: () => null }))
vi.mock('@/components/dialogs/DeleteAgentDialog', () => ({ DeleteAgentDialog: () => null }))
vi.mock('@/components/agent/share/ShareAgentDialog', () => ({ ShareAgentDialog: () => null }))
vi.mock('@/hooks/useConnectorServices', () => ({ useConnectorServices: () => ({ needsConfig: false }) }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live', needsMachineReason: null }) }))

// happy-dom's Web Animations reject on cancel, which motion does on every retarget: without them motion
// runs its own frame loop, which completes like a browser's.
for (const proto of [Element.prototype, HTMLElement.prototype]) Reflect.deleteProperty(proto, 'animate')

const { AgentPanel } = await import('@/components/agent/AgentPanel')

let container: HTMLDivElement
let root: Root

function find(selector: string): HTMLElement {
    const element = container.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`${selector} is not in the panel`)
    return element
}

function button(label: string): HTMLButtonElement {
    const match = [...container.querySelectorAll('button')].find(element => element.getAttribute('aria-label') === label || element.textContent === label)
    if (!match) throw new Error(`no button "${label}"`)
    return match
}

const painted = (element: HTMLElement | null) => !!element && !element.closest('.invisible')
const query = (selector: string) => container.querySelector<HTMLElement>(selector)

async function click(label: string) {
    await act(async () => button(label).click())
}

async function mount() {
    await act(async () => root.render(createElement(AgentPanel)))
}

const underneath = () => ({
    thread: query('[data-chat="a1"]'),
    face: query('button[aria-label="Coworker card"]'),
    scrim: query('button[aria-label="Back to the chat"]'),
    card: query('[data-card]'),
})

beforeEach(() => {
    mocks.screen = 'phone'
    mocks.board = {
        agents: [{ id: 'a1', name: 'Managing Editor', disabledAt: null }],
        selectedAgentId: 'a1',
        selectAgent: vi.fn(),
        sessions: [],
        agentFocusRequest: null,
        clearAgentFocus: vi.fn(),
        agentFileFocus: null,
        agentDataFocus: null,
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('AgentPanel, a screen opened from the card', () => {
    it('paints nothing it covers once it has grown: the blurred layers go, the thread and the card stay mounted but hidden', async () => {
        await mount()
        await click('Coworker card')
        await click('Apps')

        await vi.waitFor(() => expect(underneath().scrim).toBeNull(), { timeout: 3000 })
        const layers = underneath()
        expect(painted(layers.face)).toBe(false)
        expect(layers.thread).not.toBeNull()
        expect(painted(layers.thread)).toBe(false)
        expect(layers.card).not.toBeNull()
        expect(painted(layers.card)).toBe(false)
        expect(painted(find('[data-screen]'))).toBe(true)
    })

    it('leaves the card painted while the screen is still growing out of it', async () => {
        await mount()
        await click('Coworker card')
        await click('Apps')

        const layers = underneath()
        expect(painted(layers.card)).toBe(true)
        expect(painted(layers.thread)).toBe(true)
    })

    it('paints everything again as soon as the way back starts, before the screen folds', async () => {
        await mount()
        await click('Coworker card')
        await click('Apps')
        await vi.waitFor(() => expect(underneath().scrim).toBeNull(), { timeout: 3000 })

        await click('Back to the card')

        const layers = underneath()
        expect(painted(layers.thread)).toBe(true)
        expect(painted(layers.face)).toBe(true)
        expect(painted(layers.scrim)).toBe(true)
        expect(painted(layers.card)).toBe(true)
    })

    it('opens a screen reached by a link in place of the thread, with no card behind it', async () => {
        mocks.board.agentFileFocus = { agentId: 'a1', path: 'notes.md' }
        await mount()

        expect(painted(find('[data-screen]'))).toBe(true)
        expect(container.querySelector('[data-card]')).toBeNull()
        expect(find('[data-chat="a1"]').parentElement?.className).toBe('hidden')
    })

    // RER-918: on the board the screen covers the thread, so a new conversation from the menu folds it.
    it('folds the screen for a new conversation asked from the coworker menu', async () => {
        await mount()
        await click('Coworker card')
        await click('Apps')
        await vi.waitFor(() => expect(underneath().scrim).toBeNull(), { timeout: 3000 })

        mocks.board.agentFocusRequest = { agentId: 'a1', surface: 'newThread' }
        await mount()

        await vi.waitFor(() => expect(query('[data-screen]')).toBeNull(), { timeout: 3000 })
        expect(painted(find('[data-chat="a1"]'))).toBe(true)
    })
})

describe('AgentPanel, the conversations button', () => {
    it('lights no dot while conversations are running, only when one needs the person (RER-657)', async () => {
        mocks.board.sessions = [
            { id: 's1', agentId: 'a1', status: 'working' },
            { id: 's2', agentId: 'a1', status: 'working' },
            { id: 's3', agentId: 'a1', status: 'idle' },
        ]
        await mount()
        expect(mocks.chatsAttention).toBe(0)
    })
})

describe('AgentPanel on a wide screen', () => {
    it('opens the card in a column beside the chat, which stays readable, and grows a screen out of it over the chat', async () => {
        mocks.screen = 'wide'
        await mount()
        await click('Coworker card')

        const card = find('[data-card]')
        expect(card.closest('[data-side-panel-body]')).toBeNull()
        expect(card.closest('aside')).not.toBeNull()
        expect(underneath().scrim).toBeNull()

        await click('Apps')
        expect(painted(find('[data-screen]'))).toBe(true)
        expect(find('[data-screen]').closest('[data-side-panel-body]')).not.toBeNull()
    })
})
