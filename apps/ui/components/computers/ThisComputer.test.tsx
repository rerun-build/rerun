// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION, type DesktopAdminPasswordResult, type DesktopRemoteAdminState, type DesktopRemoteComputerState } from '@rerun/contracts'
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

function runInDesktopApp(admin: DesktopRemoteAdminState | null | undefined, withAdminApi = true) {
    const state = stateWith(admin)
    setAdmin.mockResolvedValue(state)
    forgetAdminPassword.mockResolvedValue(state)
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
    for (const mock of [setAdmin, saveAdminPassword, forgetAdminPassword]) mock.mockReset()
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
