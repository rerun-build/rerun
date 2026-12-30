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
const removeScreenGrant = vi.hoisted(() => vi.fn<(computerId: string, grantId: string) => Promise<{ ok: true }>>())
const removeMcpLaunch = vi.hoisted(() => vi.fn<(computerId: string, launchId: string) => Promise<{ ok: true }>>(async () => ({ ok: true })))
const updateSettings = vi.fn<(id: string, patch: unknown) => Promise<{ ok: true }>>(async () => ({ ok: true }))
vi.mock('@/app/api/_actions/remote-computers.actions', () => ({
    removeScreenGrantAction: (computerId: string, grantId: string) => removeScreenGrant(computerId, grantId),
    removeMcpLaunchAction: (computerId: string, launchId: string) => removeMcpLaunch(computerId, launchId),
    computerJobsAction: async () => ({ ok: true, jobs: [] }),
    stopComputerJobAction: async () => ({ ok: true }),
    unlinkComputerAction: async () => ({ ok: true }),
    updateComputerSettingsAction: (id: string, patch: unknown) => updateSettings(id, patch),
    linkThisComputerAction: async () => ({ ok: false }),
}))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 7 } }) }))
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: unknown }) => children }))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))
vi.mock('@/hooks/useCoworkerOptions', () => ({
    useCoworkerOptions: () => [
        { id: 'foreman', name: 'Chief of Staff' },
        { id: 'scout', name: 'Scout' },
    ],
}))
vi.mock('@/components/notifications/settings/CoworkerRules', () => ({ CoworkerAvatar: () => null }))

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
        settings: { mode: 'remember', unattended: true, allowedPrograms: [], allowedFolders: [], screenAlways: false, screenGrants: [], coworkers: [], askAlways: [], mcpLaunches: [] },
        runningJobs: 0,
        canManage: true,
        ...overrides,
    }
}

const MBP = computer({})
const LINUX = computer({ id: 'lubu-id', name: 'lubu', handle: 'lubu', os: 'linux', arch: 'x64' })
const OTHER_MAC = computer({ id: 'studio-id', name: 'Studio', handle: 'studio' })

const openSettings = vi.fn()

// The desktop app on the Mac linked as MBP. `answer` holds getState back until the test releases it.
function runInDesktopApp({ answer, workspaceId = 7 }: { answer?: Promise<void>; workspaceId?: number } = {}) {
    const state: DesktopRemoteComputerState = {
        machine: { os: 'mac', arch: 'arm64', hostname: 'mbp', suggestedName: 'MBP' },
        links: [{ computerId: MBP.id, name: 'MBP', handle: 'mbp', workspaceId, workspaceName: 'Acme', hubOrigin: 'https://app.rerun.build', linkedAt: MBP.linkedAt, status: 'online' }],
        paused: false,
        workDir: '/Users/lea/Rerun',
        secureStorage: true,
        runningJobs: 0,
        screen: { enabled: false, permissions: { screenRecording: false, accessibility: false }, session: null },
    }
    window.rerunShell = {
        apiVersion: DESKTOP_SHELL_API_VERSION,
        version: '0.10.0',
        platform: 'mac',
        channel: 'stable',
        capabilities: ['remoteComputer', 'remoteScreen'],
        remoteComputer: { getState: async () => (await answer, state), onState: () => () => {} },
    } as never
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    openSettings.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete window.rerunShell
})

async function renderList(computers: ComputerItem[] = [LINUX, MBP, OTHER_MAC]) {
    await act(async () => root.render(createElement(ComputersPanel, { list: { computers, engine: 'ok' }, error: null, onChanged: () => {}, onOpenSettings: openSettings })))
}

async function openDetail(item: ComputerItem, computers?: ComputerItem[]) {
    await renderList(computers)
    const row = [...container.querySelectorAll('button, [role="button"]')].find(element => element.textContent?.includes(item.name)) as HTMLElement
    await act(async () => row.click())
}

const buttonNamed = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent === label)

describe('the computer the app runs on', () => {
    it('comes first, apart from the others', async () => {
        runInDesktopApp()
        await renderList()
        expect(container.textContent).toMatch(/This computer.*MBP.*Other computers.*lubu.*Studio/)
    })

    it('waits for the desktop app to say which one it is', async () => {
        let release = () => {}
        runInDesktopApp({ answer: new Promise<void>(resolve => (release = resolve)) })
        await renderList()
        expect(container.textContent).not.toContain('MBP')
        await act(async () => release())
        expect(container.textContent).toMatch(/This computer.*MBP/)
    })

    it('sends to its settings page, where it is unlinked', async () => {
        runInDesktopApp()
        await openDetail(MBP)
        expect(container.textContent).toContain('Screen control, Mac apps, working folder')
        expect(container.textContent).not.toContain(SCREEN_OFF)
        expect(buttonNamed('Remove computer')).toBeUndefined()
        await act(async () => buttonNamed('Open')?.click())
        expect(openSettings).toHaveBeenCalled()
    })

    it('opens its settings from the list while it is linked to another workspace only', async () => {
        runInDesktopApp({ workspaceId: 8 })
        await openDetail(MBP, [LINUX])
        expect(openSettings).toHaveBeenCalled()
        expect(buttonNamed('Link')).toBeDefined()
    })

    it('says no computer is linked when the workspace lost it before the app heard', async () => {
        runInDesktopApp()
        await renderList([])
        expect(container.textContent).toContain('No computer linked')
    })
})

describe('the Screen block of another computer', () => {
    it('reads the screen of a Linux computer as of any other, from what it offers', async () => {
        runInDesktopApp()
        await openDetail(LINUX)
        expect(container.textContent).toContain(SCREEN_OFF)
        expect(container.textContent).not.toContain('Not on Linux yet')
    })

    it('says a Linux computer whose screen is on is on', async () => {
        const linuxOn: ComputerItem = { ...LINUX, capabilities: [...LINUX.capabilities, 'screen'] }
        await openDetail(linuxOn, [MBP, linuxOn, OTHER_MAC])
        expect(container.textContent).toContain('On. A coworker may use one window of it, with your yes.')
    })

    it('sends to the app from the web, where any computer can be removed', async () => {
        await openDetail(MBP)
        expect(container.textContent).toContain(SCREEN_OFF)
        expect(buttonNamed('Open')).toBeUndefined()
        expect(buttonNamed('Remove computer')).toBeDefined()
    })

    it('sends to the app for another computer than this one, removed from here', async () => {
        runInDesktopApp()
        await openDetail(OTHER_MAC)
        expect(container.textContent).toContain(SCREEN_OFF)
        expect(buttonNamed('Open')).toBeUndefined()
        expect(buttonNamed('Remove computer')).toBeDefined()
    })
})

// RER-1098: the windows kept for coworkers, each taken off by its id.
describe('the windows kept on a computer', () => {
    const until = new Date(Date.now() + 3_600_000).toISOString()
    const grant = (id: string, app: string) => ({ id, agentId: 'a1', agentName: 'Julia', app, title: 'release', until, grantedAt: '2026-12-15T10:00:00.000Z' })
    const KEPT = computer({ settings: { ...MBP.settings!, screenGrants: [grant('g1', 'Conductor'), grant('g2', 'Notes')] } })

    it('takes one off by its id, gone from the list before the box answers', async () => {
        let answer = (_value: { ok: true }) => {}
        removeScreenGrant.mockReturnValue(new Promise(resolve => (answer = resolve)))
        await openDetail(KEPT, [KEPT])
        expect(container.textContent).toContain('Julia · Conductor')
        const stop = container.querySelector<HTMLElement>('[aria-label="Stop allowing Conductor"]')
        await act(async () => stop?.click())
        expect(removeScreenGrant).toHaveBeenCalledWith(KEPT.id, 'g1')
        expect(container.textContent).not.toContain('Julia · Conductor')
        expect(container.textContent).toContain('Julia · Notes')
        await act(async () => answer({ ok: true }))
    })

    it('shows nothing under Screen when no window is kept', async () => {
        await openDetail(MBP)
        expect(container.textContent).not.toContain('No window kept')
    })
})

// RER-1388: the MCP launches kept on a computer show in every mode, each taken off by its id.
describe('the MCP launches kept on a computer', () => {
    const launch = { id: 'l1', server: 'proton-diag', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true as const }], grantedAt: '2026-12-19T10:00:00.000Z' }
    const KEPT = computer({ settings: { ...MBP.settings!, mode: 'ask', mcpLaunches: [launch] } })

    it('lists one even in Ask every time, and takes it off by its id', async () => {
        await openDetail(KEPT, [KEPT])
        expect(container.textContent).toContain('MCP servers')
        expect(container.textContent).toContain('/opt/homebrew/bin/python3 diagnose.py --arg')
        const stop = container.querySelector<HTMLElement>('[aria-label="Stop allowing proton-diag"]')
        await act(async () => stop?.click())
        expect(removeMcpLaunch).toHaveBeenCalledWith(KEPT.id, 'l1')
        expect(container.textContent).not.toContain('MCP servers')
    })

    it('has no section when none is kept', async () => {
        await openDetail(MBP)
        expect(container.textContent).not.toContain('MCP servers')
    })
})

describe('the modes of the coworkers on a computer', () => {
    const SCOUT_FULL = computer({ settings: { ...MBP.settings!, mode: 'ask', coworkers: [{ agentId: 'scout', mode: 'full', expiresAt: null }], askAlways: ['git'] } })
    const button = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)

    beforeEach(() => updateSettings.mockClear())

    it('lists the coworkers with a mode of their own, with what always asks', async () => {
        await openDetail(SCOUT_FULL, [SCOUT_FULL])
        expect(button('Approval mode of Scout on this computer')?.textContent).toContain('Full access')
        expect(button('How long Scout keeps its mode')?.textContent).toContain('No end date')
        expect(container.textContent).toContain('Every other coworker follows Ask every time')
        expect(container.textContent).toContain('git')
    })

    it('gives a coworker back to the computer mode', async () => {
        await openDetail(SCOUT_FULL, [SCOUT_FULL])
        await act(async () => button("Back to the computer's mode for Scout")?.click())
        expect(updateSettings).toHaveBeenCalledWith(MBP.id, { coworkers: [] })
    })

    it('stops asking for an entry of Always asks', async () => {
        await openDetail(SCOUT_FULL, [SCOUT_FULL])
        await act(async () => button('Stop asking for git')?.click())
        expect(updateSettings).toHaveBeenCalledWith(MBP.id, { askAlways: [] })
    })

    it('shows no Always asks while no coworker has a mode of its own', async () => {
        await openDetail(MBP, [MBP])
        expect(container.textContent).toContain('Per coworker')
        expect(container.textContent).not.toContain('Always asks')
    })
})
