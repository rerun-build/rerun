// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION, type DesktopAdminPasswordResult, type DesktopMacAppState, type DesktopRemoteAdminState, type DesktopRemoteComputerState, type DesktopRemoteLink, type MacApp, type MacPermission } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))
vi.mock('@/app/api/_actions/remote-computers.actions', () => ({ linkThisComputerAction: async () => ({ ok: false }) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 7 } }) }))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))

const { ThisComputerSection } = await import('./ThisComputer')

const setAdmin = vi.fn<(enabled: boolean) => Promise<DesktopRemoteComputerState>>()
const saveAdminPassword = vi.fn<(password: string) => Promise<DesktopAdminPasswordResult>>()
const forgetAdminPassword = vi.fn<() => Promise<DesktopRemoteComputerState>>()
const setAdminRemote = vi.fn<(allowed: boolean) => Promise<DesktopRemoteComputerState>>()

function stateWith(admin: DesktopRemoteAdminState | null | undefined): DesktopRemoteComputerState {
    return {
        machine: { os: 'linux', arch: 'x64', hostname: 'lubu', suggestedName: 'lubu' },
        links: [{ computerId: 'c1', name: 'lubu', handle: 'lubu', workspaceId: 7, workspaceName: 'Acme', hubOrigin: 'https://app.rerun.build', linkedAt: '2026-12-04T13:27:14Z', status: 'online' }],
        paused: false,
        workDir: '/home/lea/Rerun',
        secureStorage: true,
        runningJobs: 0,
        screen: null,
        admin,
    }
}

function runInDesktopApp(admin: DesktopRemoteAdminState | null | undefined, withAdminApi = true, withRemoteApi = true) {
    const state = stateWith(admin)
    setAdmin.mockResolvedValue(state)
    forgetAdminPassword.mockResolvedValue(state)
    setAdminRemote.mockResolvedValue(state)
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.11.0',
        platform: 'linux',
        channel: 'stable',
        capabilities: ['remoteComputer'],
        remoteComputer: {
            getState: async () => state,
            onState: () => () => {},
            setPaused: async () => state,
            chooseWorkDir: async () => state,
            ...(withAdminApi ? { setAdmin, saveAdminPassword, forgetAdminPassword } : {}),
            ...(withAdminApi && withRemoteApi ? { setAdminRemote } : {}),
        },
    } as never
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    for (const mock of [setAdmin, saveAdminPassword, forgetAdminPassword, setAdminRemote]) mock.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete window.rerunShell
})

async function render() {
    await act(async () => root.render(createElement(ThisComputerSection)))
}

const adminSwitch = () => container.querySelector<HTMLElement>('[data-testid="computer-admin"]')
const passwordField = () => container.querySelector<HTMLInputElement>('#computer-admin-password')
const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent === label) as HTMLButtonElement | undefined

function type(value: string) {
    const input = passwordField()!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

const unlink = vi.fn<(computerId: string) => Promise<DesktopRemoteComputerState>>()

const linkTo = (computerId: string, workspaceId: number, workspaceName: string, status: DesktopRemoteLink['status'] = 'online'): DesktopRemoteLink => ({ computerId, name: 'lubu', handle: 'lubu', workspaceId, workspaceName, hubOrigin: 'https://app.rerun.build', linkedAt: '2026-12-04T13:27:14Z', status })
const HERE = linkTo('c1', 7, 'Acme')
const ELSEWHERE = linkTo('c2', 8, 'Léa Personal')

function runLinkedTo(links: DesktopRemoteLink[]) {
    const state = { ...stateWith(null), links }
    unlink.mockReset().mockResolvedValue(state)
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.11.0',
        platform: 'linux',
        channel: 'stable',
        capabilities: ['remoteComputer'],
        remoteComputer: { getState: async () => state, onState: () => () => {}, setPaused: async () => state, chooseWorkDir: async () => state, unlink },
    } as never
}

describe('the workspaces of This computer', () => {
    it('are each unlinked on their own, once confirmed', async () => {
        runLinkedTo([HERE, ELSEWHERE])
        await render()
        expect(container.textContent).toContain('The same for every workspace it is linked to: Acme and Léa Personal')
        expect(button('Link')).toBeUndefined()
        await act(async () => container.querySelector<HTMLElement>('[aria-label="Unlink from Léa Personal"]')?.click())
        expect(document.body.textContent).toContain('Coworkers of Léa Personal will no longer run anything here')
        expect(unlink).not.toHaveBeenCalled()
        const confirm = [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button, [role="dialog"] button')].find(element => element.textContent === 'Unlink')
        await act(async () => confirm?.click())
        expect(unlink).toHaveBeenCalledWith('c2')
    })

    it('say nothing of the others while there is one', async () => {
        runLinkedTo([HERE])
        await render()
        expect(container.textContent).toContain('What coworkers can use')
        expect(container.textContent).not.toContain('The same for every workspace')
    })

    it('offer to link this one while the computer is lent to another, whose settings stay', async () => {
        runLinkedTo([ELSEWHERE])
        await render()
        expect(container.textContent).toContain('Linked to Léa Personal, not to this workspace')
        expect(button('Link')).toBeDefined()
        expect(container.textContent).toContain('Working folder')
    })

    it('leave only the offer when there is none, a revoked link counting for none', async () => {
        runLinkedTo([linkTo('c1', 7, 'Acme', 'revoked')])
        await render()
        expect(container.textContent).toContain('Let coworkers run commands and long jobs here')
        expect(button('Link')).toBeDefined()
        expect(container.textContent).not.toContain('Linked to')
        expect(container.textContent).not.toContain('Working folder')
    })
})

describe('Admin commands in This computer', () => {
    it('are switched on here, off by default, without asking for a password yet', async () => {
        runInDesktopApp({ enabled: false, passwordSaved: false })
        await render()
        expect(container.textContent).toContain('Admin commands')
        expect(passwordField()).toBeNull()
        await act(async () => adminSwitch()?.click())
        expect(setAdmin).toHaveBeenCalledWith(true)
    })

    it('keep the password only once sudo took it, and say when it did not', async () => {
        runInDesktopApp({ enabled: true, passwordSaved: false })
        await render()
        expect(button('Save')?.disabled).toBe(true)
        expect(button('Cancel')).toBeUndefined()
        saveAdminPassword.mockResolvedValueOnce({ ok: false, reason: 'wrong' })
        type('hunter2')
        await act(async () => button('Save')?.click())
        expect(saveAdminPassword).toHaveBeenCalledWith('hunter2')
        expect(container.textContent).toContain('Wrong password')
        expect(passwordField()?.getAttribute('aria-invalid')).toBe('true')
        type('hunter3')
        expect(container.textContent).not.toContain('Wrong password')
    })

    it('show a kept password, changed or removed from here', async () => {
        runInDesktopApp({ enabled: true, passwordSaved: true })
        await render()
        expect(container.textContent).toContain('In the keychain')
        expect(passwordField()).toBeNull()
        await act(async () => button('Change')?.click())
        expect(passwordField()).not.toBeNull()
        await act(async () => button('Cancel')?.click())
        expect(container.textContent).toContain('In the keychain')
        await act(async () => button('Remove')?.click())
        expect(forgetAdminPassword).toHaveBeenCalled()
    })

    it('keep the password within reach once off, so it can still be removed', async () => {
        runInDesktopApp({ enabled: false, passwordSaved: true, remoteAllowed: true })
        await render()
        expect(container.textContent).toContain('Off. You can turn it on from your other devices')
        await act(async () => button('Remove')?.click())
        expect(forgetAdminPassword).toHaveBeenCalled()
    })

    it('are opened to the other devices only on purpose, once a password is kept', async () => {
        const otherDevices = () => container.querySelector<HTMLElement>('[data-testid="computer-admin-other-devices"]')
        runInDesktopApp({ enabled: true, passwordSaved: false })
        await render()
        expect(otherDevices()).toBeNull()
        act(() => root.unmount())
        root = createRoot(container)
        runInDesktopApp({ enabled: true, passwordSaved: true })
        await render()
        expect(otherDevices()?.getAttribute('aria-checked')).toBe('false')
        await act(async () => otherDevices()?.click())
        expect(setAdminRemote).toHaveBeenCalledWith(true)
        act(() => root.unmount())
        root = createRoot(container)
        runInDesktopApp({ enabled: true, passwordSaved: true }, true, false)
        await render()
        expect(otherDevices()).toBeNull()
    })

    it('stay out of sight where the app cannot keep a password, or is too old to', async () => {
        runInDesktopApp(null)
        await render()
        expect(container.textContent).not.toContain('Admin commands')
        act(() => root.unmount())
        root = createRoot(container)
        runInDesktopApp({ enabled: false, passwordSaved: false }, false)
        await render()
        expect(container.textContent).not.toContain('Admin commands')
    })
})

const setMacApp = vi.fn<(app: MacApp, enabled: boolean) => Promise<DesktopRemoteComputerState>>()
const openMacAppPermission = vi.fn<(permission: MacPermission) => Promise<void>>()

const MIXED: DesktopMacAppState[] = [
    { app: 'reminders', enabled: true, granted: { reminders: true } },
    { app: 'notes', enabled: true, granted: { automation: false } },
    { app: 'messages', enabled: true, granted: { automation: true, fullDiskAccess: false } },
    { app: 'mail', enabled: false, granted: { automation: false } },
    { app: 'contacts', enabled: false, granted: { contacts: false } },
    { app: 'calendar', enabled: false, granted: { calendars: false } },
]

function runOnMac(macApps: DesktopMacAppState[] | null, { os = 'mac', withApi = true }: { os?: 'mac' | 'win'; withApi?: boolean } = {}) {
    const state: DesktopRemoteComputerState = { ...stateWith(null), machine: { os, arch: 'arm64', hostname: 'studio', suggestedName: 'Studio' }, macApps }
    setMacApp.mockResolvedValue(state)
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.16.0',
        platform: os,
        channel: 'stable',
        capabilities: ['remoteComputer'],
        remoteComputer: {
            getState: async () => state,
            onState: () => () => {},
            setPaused: async () => state,
            chooseWorkDir: async () => state,
            ...(withApi ? { setMacApp, openMacAppPermission } : {}),
        },
    } as never
}

describe('Mac apps in This computer', () => {
    beforeEach(() => {
        setMacApp.mockReset()
        openMacAppPermission.mockReset()
    })

    it('lists the apps of the Mac with what macOS still has to allow under the ones turned on', async () => {
        runOnMac(MIXED)
        await render()
        expect(container.textContent).toContain('Mac apps')
        for (const label of ['Reminders', 'Notes', 'Messages', 'Mail', 'Contacts', 'Calendar']) expect(container.textContent).toContain(label)
        expect(container.textContent).toContain('Full Disk Access')
        await act(async () => button('Open System Settings')?.click())
        expect(openMacAppPermission).toHaveBeenCalledWith('automation')
    })

    it('turns one app on or off from its switch, and all the others with Turn all on', async () => {
        runOnMac(MIXED)
        await render()
        await act(async () => container.querySelector<HTMLElement>('[data-testid="mac-app-mail"]')?.click())
        expect(setMacApp).toHaveBeenCalledWith('mail', true)
        setMacApp.mockClear()
        await act(async () => button('Turn all on')?.click())
        expect(setMacApp.mock.calls).toEqual([
            ['mail', true],
            ['contacts', true],
            ['calendar', true],
        ])
    })

    it('stays out of sight away from a Mac, and in an app too old to lend its apps', async () => {
        runOnMac(MIXED, { os: 'win' })
        await render()
        expect(container.textContent).not.toContain('Mac apps')
        act(() => root.unmount())
        root = createRoot(container)
        runOnMac(MIXED, { withApi: false })
        await render()
        expect(container.textContent).not.toContain('Mac apps')
    })
})

describe('the terminal of This computer', () => {
    const setTerminal = vi.fn()

    function runWithTerminal(terminal: DesktopRemoteComputerState['terminal']) {
        const state = { ...stateWith(null), terminal }
        setTerminal.mockReset().mockResolvedValue(state)
        window.rerunShell = {
            apiVersion: DESKTOP_SHELL_API_VERSION,
            version: '0.12.0',
            platform: 'linux',
            channel: 'stable',
            capabilities: ['remoteComputer'],
            remoteComputer: { getState: async () => state, onState: () => () => {}, setPaused: async () => state, chooseWorkDir: async () => state, setTerminal },
        } as never
    }
    const terminalSwitch = () => container.querySelector<HTMLElement>('[data-testid="computer-terminal"]')

    it('is switched on here, and only where this computer can open one', async () => {
        runWithTerminal({ enabled: false })
        await render()
        const control = terminalSwitch()!.closest('[role="switch"]') ?? terminalSwitch()!.querySelector('[role="switch"]') ?? terminalSwitch()!
        await act(async () => (control as HTMLElement).click())
        expect(setTerminal).toHaveBeenCalledWith(true)
    })

    it('is not offered by a desktop app that has none', async () => {
        runWithTerminal(undefined)
        await render()
        expect(container.textContent).toContain('Working folder')
        expect(terminalSwitch()).toBeNull()
    })
})
