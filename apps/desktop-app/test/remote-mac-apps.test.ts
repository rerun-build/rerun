import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MacApp, RemoteAckFrame, RemoteEventFrame } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { MAC_PERMISSION_PANES, MacApps, type MacAppsDeps } from '../src/main/remote-computer/apps'
import type { WorkerToMain } from '../src/shared/remote-worker'
import { ComputerWorker } from '../src/worker/computer-worker'

type Status = { reminders: boolean; calendars: boolean; contacts: boolean; fullDiskAccess: boolean; automation: Record<string, boolean | null> }

const NOTHING: Status = { reminders: false, calendars: false, contacts: false, fullDiskAccess: false, automation: { notes: null, mail: null, messages: null } }

function setup(options: { enabled?: MacApp[]; status?: Partial<Status>; failCall?: string } = {}) {
    let enabled = options.enabled ?? []
    let status: Status = { ...NOTHING, ...options.status }
    let automation: Partial<Record<'notes' | 'mail' | 'messages', boolean>> = {}
    let saves = 0
    const requests: { cmd: string; fields?: Record<string, unknown> }[] = []
    const opened: string[] = []
    const deps: MacAppsDeps = {
        request: async (cmd, fields) => {
            requests.push({ cmd, fields })
            if (cmd === 'status') return status as unknown as Record<string, unknown>
            if (cmd === 'ask') {
                if (fields?.app === 'reminders') status = { ...status, reminders: true }
                return {}
            }
            if (options.failCall) throw new Error(options.failCall)
            return { data: { items: [{ id: 'r1', title: 'Buy milk' }] } }
        },
        icon: async path => (path.includes('Reminders') ? 'data:image/png;base64,AAA' : undefined),
        enabled: () => enabled,
        saveEnabled: apps => (enabled = apps),
        automation: () => automation,
        saveAutomation: known => {
            saves += 1
            automation = known
        },
        openExternal: async url => void opened.push(url),
        onChange: () => {},
    }
    return { apps: new MacApps(deps), requests, opened, enabled: () => enabled, setStatus: (next: Partial<Status>) => (status = { ...status, ...next }), automation: () => automation, saves: () => saves }
}

describe('the Mac apps of this computer', () => {
    it('lists the six apps in order, off, with their permissions and the icons read on the Mac', async () => {
        const { apps } = setup()
        await apps.refresh()
        await new Promise(resolve => setTimeout(resolve, 0))
        const state = apps.state()
        expect(state.map(item => item.app)).toEqual(['reminders', 'notes', 'messages', 'mail', 'contacts', 'calendar'])
        expect(state.every(item => !item.enabled)).toBe(true)
        expect(state.find(item => item.app === 'messages')?.granted).toEqual({ automation: false, fullDiskAccess: false })
        expect(state[0]!.icon).toBe('data:image/png;base64,AAA')
        expect(state[1]!.icon).toBeUndefined()
    })

    it('asks macOS for what an app needs when it is turned on, and nothing when turned off', async () => {
        const { apps, requests, enabled } = setup()
        await apps.setEnabled('reminders', true)
        expect(enabled()).toEqual(['reminders'])
        expect(requests.filter(request => request.cmd === 'ask')).toEqual([{ cmd: 'ask', fields: { app: 'reminders' } }])
        expect(apps.state()[0]!.granted).toEqual({ reminders: true })
        await apps.setEnabled('reminders', false)
        expect(enabled()).toEqual([])
        expect(requests.filter(request => request.cmd === 'ask')).toHaveLength(1)
    })

    it('keeps the last Automation answer while the app it drives is not running', async () => {
        const { apps, setStatus, automation } = setup({ enabled: ['notes'] })
        setStatus({ automation: { notes: true, mail: null, messages: null } })
        await apps.refresh()
        expect(automation()).toEqual({ notes: true })
        setStatus({ automation: { notes: null, mail: null, messages: null } })
        await apps.refresh()
        expect(apps.state()[1]!.granted).toEqual({ automation: true })
    })

    it('writes the settings only when an Automation answer changed', async () => {
        const { apps, setStatus, saves } = setup({ enabled: ['notes'] })
        setStatus({ automation: { notes: true, mail: null, messages: null } })
        await apps.refresh()
        await apps.refresh()
        expect(saves()).toBe(1)
    })

    it('opens the pane of System Settings each permission lives in', async () => {
        const { apps, opened } = setup()
        await apps.openPermission('fullDiskAccess')
        expect(opened).toEqual([MAC_PERMISSION_PANES.fullDiskAccess])
        expect(opened[0]).toContain('Privacy_AllFiles')
    })

    it('runs a call of an app that is on and allowed', async () => {
        const { apps, requests } = setup({ enabled: ['reminders'], status: { reminders: true } })
        expect(await apps.call({ call: { action: 'reminders.list' } })).toEqual({ data: { items: [{ id: 'r1', title: 'Buy milk' }] } })
        expect(requests.at(-1)).toMatchObject({ cmd: 'call', fields: { call: { action: 'reminders.list', includeCompleted: false, limit: 50 } } })
    })

    it('refuses an app turned off, a permission macOS has not given, and an unknown action', async () => {
        const off = setup({ status: { reminders: true } })
        await expect(off.apps.call({ call: { action: 'reminders.lists' } })).rejects.toMatchObject({ code: 'capability_off', message: expect.stringContaining('Reminders is off on this Mac') })
        const denied = setup({ enabled: ['messages'], status: { automation: { notes: null, mail: null, messages: true } } })
        await expect(denied.apps.call({ call: { action: 'messages.read', chat: '+15551234' } })).rejects.toMatchObject({ code: 'permission', message: expect.stringContaining('Full Disk Access') })
        await expect(off.apps.call({ call: { action: 'reminders.delete' } })).rejects.toMatchObject({ code: 'invalid' })
    })

    it('sends a message without Full Disk Access, which only reading needs', async () => {
        const { apps } = setup({ enabled: ['messages'] })
        await expect(apps.call({ call: { action: 'messages.send', to: '+15551234', text: 'On my way' } })).resolves.toBeDefined()
    })

    it('says a permission is missing when the script says so', async () => {
        const { apps } = setup({ enabled: ['notes'], failCall: 'Automation is off for Rerun on this Mac (System Settings › Privacy & Security › Automation).' })
        await expect(apps.call({ call: { action: 'notes.search' } })).rejects.toMatchObject({ code: 'permission' })
    })
})

describe('the computer worker and the Mac apps', () => {
    const link = { computerId: 'c1', hubOrigin: 'http://hub', token: 't' }

    it('offers apps with the ones switched on, hands each call to the main process, and refuses it when off', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'rerun-apps-worker-'))
        const calls: { method: string; params: Record<string, unknown> }[] = []
        const make = (capabilities: ('shell' | 'apps')[], macApps: MacApp[]) =>
            new ComputerWorker({
                dataDir: dir,
                appVersion: '1.0.0',
                settings: { paused: false, workDir: dir, capabilities, macApps },
                send: () => {},
                env: Promise.resolve({}),
                callMain: async (_computerId, method, params) => {
                    calls.push({ method, params })
                    return { data: { items: [] } }
                },
            })
        const on = make(['apps'], ['reminders'])
        expect(on.capabilities(link.computerId)).toEqual(['apps'])
        expect(await on.handle({ type: 'req', id: '1', method: 'apps.call', params: { call: { action: 'reminders.lists' }, author: 'Julia' } }, link)).toEqual({ data: { items: [] } })
        expect(calls).toEqual([{ method: 'apps.call', params: { call: { action: 'reminders.lists' }, author: 'Julia' } }])
        const off = make(['shell'], [])
        await expect(off.handle({ type: 'req', id: '2', method: 'apps.call', params: { call: { action: 'reminders.lists' } } }, link)).rejects.toMatchObject({ code: 'capability_off' })
        await expect(on.handle({ type: 'req', id: '3', method: 'apps.call', params: { call: { action: 'reminders.nope' } } }, link)).rejects.toMatchObject({ code: 'invalid' })
        on.shutdown()
        off.shutdown()
    })

    it('hands the messages to the main process and back, and says once acknowledged that one left', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'rerun-apps-messages-'))
        const calls: { method: string; params: Record<string, unknown> }[] = []
        const sent: WorkerToMain[] = []
        const worker = new ComputerWorker({
            dataDir: dir,
            appVersion: '1.0.0',
            settings: { paused: false, workDir: dir, capabilities: ['apps'], macApps: ['messages'] },
            send: message => void sent.push(message),
            env: Promise.resolve({}),
            callMain: async (_computerId, method, params) => {
                calls.push({ method, params })
                return { watching: true }
            },
        })
        expect(await worker.handle({ type: 'req', id: '1', method: 'apps.watch', params: { imessage: true, chats: [] } }, link)).toEqual({ watching: true })
        expect(calls).toEqual([{ method: 'apps.watch', params: { imessage: true, chats: [] } }])
        expect(sent.filter(message => message.type === 'activity')).toEqual([])
        const told: RemoteEventFrame[] = []
        const internals = worker as unknown as { links: Map<string, { send: (frame: RemoteEventFrame) => void; stop: () => void }>; acknowledged: (computerId: string, ack: RemoteAckFrame) => void }
        internals.links.set('c1', { send: frame => void told.push(frame), stop: () => {} })
        const message = { id: 'guid-1', chat: { id: '+15550100', name: 'Sam', group: false }, from: { handle: '+15550100' }, service: 'iMessage', text: 'A secret', attachments: [], at: '2026-12-31T12:00:00Z' }
        worker.messageReceived('c1', message)
        expect(told).toEqual([{ type: 'event', event: 'message.received', message }])
        internals.acknowledged('c1', { type: 'ack', event: 'message.received', messageId: 'guid-1' })
        expect(sent).toContainEqual({ type: 'message.acknowledged', computerId: 'c1', messageId: 'guid-1' })
        const activity = sent.filter(item => item.type === 'activity')
        expect(activity).toMatchObject([{ entry: { computerId: 'c1', kind: 'app', summary: 'messages.received' } }])
        expect(JSON.stringify(activity)).not.toContain('secret')
        worker.shutdown()
    })

    it('tells the engines when the apps switched on change', () => {
        const dir = mkdtempSync(join(tmpdir(), 'rerun-apps-status-'))
        const worker = new ComputerWorker({ dataDir: dir, appVersion: '1.0.0', settings: { paused: false, workDir: dir, capabilities: ['apps'], macApps: ['reminders'] }, send: () => {}, env: Promise.resolve({}) })
        const told: RemoteEventFrame[] = []
        ;(worker as unknown as { links: Map<string, { send: (frame: RemoteEventFrame) => void; stop: () => void }> }).links.set('c1', { send: frame => void told.push(frame), stop: () => {} })
        worker.setSettings({ paused: false, workDir: dir, capabilities: ['apps'], macApps: ['reminders', 'notes'] })
        expect(told).toEqual([{ type: 'event', event: 'status', paused: false, capabilities: ['apps'], apps: ['reminders', 'notes'] }])
        worker.setSettings({ paused: false, workDir: dir, capabilities: [], macApps: [] })
        expect(told.at(-1)).toMatchObject({ capabilities: [], apps: [] })
        worker.shutdown()
    })
})
