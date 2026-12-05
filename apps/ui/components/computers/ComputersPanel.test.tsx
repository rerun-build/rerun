// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION, type DesktopRemoteComputerState } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ComputerItem } from '@/lib/computers/types'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))
vi.mock('@/app/api/_actions/remote-computers.actions', () => ({
    computerJobsAction: async () => ({ ok: true, jobs: [] }),
    stopComputerJobAction: async () => ({ ok: true }),
    unlinkComputerAction: async () => ({ ok: true }),
    updateComputerSettingsAction: async () => ({ ok: true }),
    linkThisComputerAction: async () => ({ ok: false }),
}))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 7 } }) }))
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: unknown }) => children }))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))

const { ComputersPanel } = await import('./ComputersPanel')

const SCREEN_OFF = 'Off. It can only be turned on from the Rerun app on this computer.'

function computer(overrides: Partial<ComputerItem>): ComputerItem {
    return {
        id: 'mbp-id',
        name: 'MBP',
        handle: 'mbp',
        os: 'mac',
        arch: 'arm64',
        hostname: 'mbp',
        appVersion: '0.10.0',
        linkedBy: { id: 'u1', name: 'Léa' },
        linkedAt: '2026-12-04T13:27:14Z',
        lastSeenAt: '2026-12-04T16:50:00Z',
        status: 'online',
        capabilities: ['shell', 'files', 'jobs'],
        facts: null,
        settings: { mode: 'remember', unattended: true, allowedPrograms: [], allowedFolders: [], screenAlways: false },
        runningJobs: 0,
        canManage: true,
        ...overrides,
    }
}

const MBP = computer({})
const LINUX = computer({ id: 'lubu-id', name: 'lubu', handle: 'lubu', os: 'linux', arch: 'x64' })
const OTHER_MAC = computer({ id: 'studio-id', name: 'Studio', handle: 'studio' })

const setScreen = vi.fn<(enabled: boolean) => Promise<DesktopRemoteComputerState>>()

// The desktop app on the Mac linked as MBP, Screen control still off. `answer` holds getState back
// until the test releases it.
function runInDesktopApp(answer?: Promise<void>) {
    const state: DesktopRemoteComputerState = {
        machine: { os: 'mac', arch: 'arm64', hostname: 'mbp', suggestedName: 'MBP' },
        links: [{ computerId: MBP.id, name: 'MBP', handle: 'mbp', workspaceId: 7, workspaceName: 'Acme', hubOrigin: 'https://app.rerun.build', linkedAt: MBP.linkedAt, status: 'online' }],
        paused: false,
        workDir: '/Users/lea/Rerun',
        secureStorage: true,
        runningJobs: 0,
        screen: { enabled: false, permissions: { screenRecording: false, accessibility: false }, session: null },
    } as DesktopRemoteComputerState
    setScreen.mockResolvedValue(state)
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.10.0',
        platform: 'mac',
        channel: 'stable',
        capabilities: ['remoteComputer', 'remoteScreen'],
        remoteComputer: { getState: async () => (await answer, state), onState: () => () => {}, setScreen },
    } as never
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    setScreen.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete window.rerunShell
})

async function openDetail(item: ComputerItem) {
    await act(async () => root.render(createElement(ComputersPanel, { list: { computers: [MBP, LINUX, OTHER_MAC], engine: 'ok' }, error: null, onChanged: () => {} })))
    const row = [...container.querySelectorAll('button, [role="button"]')].find(element => element.textContent?.includes(item.name)) as HTMLElement
    await act(async () => row.click())
}

const screenSwitch = () => container.querySelector<HTMLElement>('#computer-screen')

describe('the Screen block of a computer', () => {
    it('offers the switch on the computer the desktop app runs on', async () => {
        runInDesktopApp()
        await openDetail(MBP)
        expect(container.textContent).not.toContain(SCREEN_OFF)
        expect(screenSwitch()).not.toBeNull()
        await act(async () => screenSwitch()?.click())
        expect(setScreen).toHaveBeenCalledWith(true)
    })

    it('shows a skeleton until the desktop app answers', async () => {
        let release = () => {}
        runInDesktopApp(new Promise<void>(resolve => (release = resolve)))
        await openDetail(MBP)
        expect(container.textContent).not.toContain(SCREEN_OFF)
        expect(screenSwitch()).toBeNull()
        await act(async () => release())
        expect(container.textContent).not.toContain(SCREEN_OFF)
        expect(screenSwitch()).not.toBeNull()
    })

    it('says a Linux computer has no screen control', async () => {
        runInDesktopApp()
        await openDetail(LINUX)
        expect(container.textContent).toContain('Not on Linux yet.')
        expect(screenSwitch()).toBeNull()
    })

    it('sends to the app from the web', async () => {
        await openDetail(MBP)
        expect(container.textContent).toContain(SCREEN_OFF)
        expect(screenSwitch()).toBeNull()
    })

    it('sends to the app for another computer than this one', async () => {
        runInDesktopApp()
        await openDetail(OTHER_MAC)
        expect(container.textContent).toContain(SCREEN_OFF)
        expect(screenSwitch()).toBeNull()
    })
})
