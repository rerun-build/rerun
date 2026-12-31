// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION, type DesktopSettings, type DesktopShellApi, type DesktopShellPlatform } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ chiefOfStaff: true }))

vi.mock('@/components/foreman/useHasChiefOfStaff', () => ({ useHasChiefOfStaff: () => mocks.chiefOfStaff }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { DesktopAnimationFields } = await import('@/components/account/DesktopAnimationFields')
const { DesktopAppPanel } = await import('@/components/account/DesktopAppPanel')
const { TooltipProvider } = await import('@/components/ui/tooltip')

const OLD_APP: DesktopSettings = { openAtLogin: false, closeToTray: true, quickAsk: true }
const MAC: DesktopSettings = {
    ...OLD_APP,
    quickAskShortcut: 'CommandOrControl+Shift+Space',
    quickAskVoiceShortcut: 'Alt+Shift+Space',
    coworkerDock: true,
    notchIsland: true,
    notchIslandSounds: true,
    linkTarget: 'browser',
    reduceMotionOnBattery: true,
    animateWhenUnfocused: true,
}
const { notchIsland: _island, notchIslandSounds: _sounds, ...WINDOWS } = MAC

let container: HTMLDivElement
let root: Root
let set: ReturnType<typeof vi.fn>

function installShell(settings: DesktopSettings, platform: DesktopShellPlatform = 'mac', capabilities = ['settings', 'update', 'quickAskShortcut', 'quickAskVoiceShortcut']) {
    let current = settings
    set = vi.fn(async (patch: Partial<DesktopSettings>) => (current = { ...current, ...patch }))
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.21.1',
        platform,
        channel: 'stable',
        capabilities,
        settings: { get: async () => current, set },
        update: { getState: async () => ({ status: 'idle' }), onState: () => () => {}, check: () => {}, install: () => {} },
        quickAsk: { pauseShortcuts: () => {}, setShortcut: async () => ({ status: 'ok', settings: current }) },
    } as unknown as DesktopShellApi
}

const render = (component: () => React.ReactNode) => act(async () => root.render(createElement(TooltipProvider, null, createElement(component))))
const text = () => container.textContent ?? ''
const byId = (id: string) => container.querySelector<HTMLElement>(`#${id}`)

// Each text in the order of the page: what comes under a title belongs to its group.
function expectInOrder(...labels: string[]) {
    let from = 0
    for (const label of labels) {
        const at = text().indexOf(label, from)
        expect(at, `"${label}" after the ones before it`).toBeGreaterThanOrEqual(0)
        from = at + label.length
    }
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mocks.chiefOfStaff = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete window.rerunShell
})

describe('the Desktop app page', () => {
    it('puts every setting of a Mac in its group', async () => {
        installShell(MAC)
        await render(DesktopAppPanel)
        expectInOrder('General', 'Open at login', 'Open links', 'Updates', 'Quick ask', 'Text', 'Voice', 'On your screen', 'Coworker dock', 'Island in the notch', 'Island sounds')
        expect(text()).not.toContain('Keep running when closed')
        expect(text()).not.toContain('Reduce motion on battery')
    })

    it('offers to keep running when closed on Windows, and no island', async () => {
        installShell(WINDOWS, 'win')
        await render(DesktopAppPanel)
        expectInOrder('General', 'Open at login', 'Keep running when closed', 'On your screen', 'Coworker dock')
        expect(text()).not.toContain('Island')
    })

    it('leaves no empty group on an older app, whose Quick ask is a switch', async () => {
        installShell(OLD_APP, 'mac', ['settings'])
        await render(DesktopAppPanel)
        expectInOrder('General', 'Open at login', 'Updates', 'Quick ask', 'Text')
        expect(text()).not.toContain('On your screen')
        expect(text()).not.toContain('Open links')
        expect(text()).not.toContain('Voice')
        expect(byId('desktop-quick-ask')?.getAttribute('role')).toBe('switch')
    })

    it('leaves Quick ask out of a workspace without a Chief of Staff', async () => {
        mocks.chiefOfStaff = false
        installShell(MAC)
        await render(DesktopAppPanel)
        expect(text()).not.toContain('Quick ask')
        expectInOrder('General', 'On your screen')
    })

    it('shows the sounds of the island only while the island is on', async () => {
        installShell({ ...MAC, notchIsland: false })
        await render(DesktopAppPanel)
        expect(byId('desktop-notch-island-sounds')).toBeNull()
        await act(async () => byId('desktop-notch-island')!.click())
        expect(byId('desktop-notch-island-sounds')?.getAttribute('aria-checked')).toBe('true')
        expect(set.mock.calls).toEqual([[{ notchIsland: true }]])
    })
})

describe('the animations of the desktop app', () => {
    it('changes one setting at a time', async () => {
        installShell(MAC)
        await render(DesktopAnimationFields)
        expectInOrder('Reduce motion on battery', 'Animate in the background')
        await act(async () => byId('desktop-reduce-motion-on-battery')!.click())
        expect(set.mock.calls).toEqual([[{ reduceMotionOnBattery: false }]])
        expect(byId('desktop-animate-when-unfocused')?.getAttribute('aria-checked')).toBe('true')
    })

    it('shows nothing on an app that does not know them', async () => {
        installShell(OLD_APP)
        await render(DesktopAnimationFields)
        expect(text()).toBe('')
    })
})
