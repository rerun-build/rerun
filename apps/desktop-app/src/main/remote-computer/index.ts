import { app, BrowserWindow, dialog, net, powerSaveBlocker, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { arch, homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { bestEffort, errorMessage, MAC_APPS, MAC_PERMISSIONS, messageWatchSchema, REMOTE_COMPUTER_TOKEN_PREFIX, type DesktopAdminPasswordResult, type DesktopRemoteComputerState, type DesktopRemoteLinkInput, type DesktopScreenPermission, type MacApp, type MacPermission, type RemoteCapability, type RemoteErrorCode } from '@rerun/contracts'
import { IPC, IPC_EVENTS } from '../../shared/ipc-channels'
import type { WorkerLinkState, WorkerLocalSettings, WorkerToMain } from '../../shared/remote-worker'
import { shellPlatform } from '../identity'
import { handle } from '../ipc'
import { currentServer } from '../main-window'
import { t } from '../messages'
import { readSettings, updateSettings } from '../settings'
import { adminSupported, forgetSudoPassword, saveSudoPassword, sudoPassword } from './admin'
import { MacApps, MacAppsFailure } from './apps'
import { MessageWatcher } from './message-watch'
import { readLinks, removeLink, saveLink, tokenOf, workerLinks } from './links'
import { keychainAvailable } from './secrets'
import { RemoteAdmin } from './remote-admin'
import { NativeHelper } from '../native-helper'
import { WorkerHost } from './worker-host'
import { ScreenFailure } from './screen/controller'
import { askScreenPermissions, openScreenPermission, screenController, screenPermissions, screenSupported } from './screen'
import { overlayMessageFor } from './screen/overlay'

// This computer as a pair of hands for the coworkers of the workspaces it is linked to. The main
// process keeps the tokens and the person's settings, the worker (`src/worker/`) the sockets and the
// commands. Linked, the app stays alive with its windows closed, on every system.

const LOCAL_CAPABILITIES: RemoteCapability[] = ['shell', 'files', 'jobs', 'mcp']

const screenEnabled = (): boolean => screenSupported() && readSettings().remoteComputer?.screen === true

const APPS_HELPER = 'rerun-apps-helper'
const appsHelperPath = (): string => (app.isPackaged ? join(process.resourcesPath, APPS_HELPER) : join(app.getAppPath(), 'native', 'mac', 'build', APPS_HELPER))
const macAppsSupported = (): boolean => process.platform === 'darwin' && existsSync(appsHelperPath())
const enabledMacApps = (): MacApp[] => (macAppsSupported() ? (readSettings().remoteComputer?.macApps ?? []).filter(item => MAC_APPS.includes(item)) : [])

const ptyFolder = (): string => (app.isPackaged ? join(process.resourcesPath, 'node-pty') : join(app.getAppPath(), 'native', 'pty', 'build', `${process.platform}-${process.arch}`))
const terminalSupported = (): boolean => existsSync(ptyFolder())
const terminalEnabled = (): boolean => terminalSupported() && readSettings().remoteComputer?.terminal === true

let linkStates = new Map<string, WorkerLinkState>()
let runningJobs = 0
let keepAwake: number | null = null
const listeners = new Set<() => void>()

const remoteAdmin = new RemoteAdmin({
    links: () => (adminSupported() ? workerLinks() : []),
    switchedOn: () => readSettings().remoteComputer?.admin === true,
    hasPassword: () => sudoPassword() !== null,
    forgetPassword: forgetSudoPassword,
    read: () => readSettings().remoteComputer?.adminRemote,
    save: adminRemote => void updateSettings({ remoteComputer: { ...readSettings().remoteComputer, adminRemote } }),
    onChange: () => void setLocal({}),
    fetch: (input, init) => net.fetch(input as string, init),
})

// Admin commands are offered only to the workspaces they are lent to, with a password sudo took: the
// worker hands that password to the commands that run sudo, and to no other.
function localSettings(): WorkerLocalSettings {
    const saved = readSettings().remoteComputer
    const macApps = enabledMacApps()
    const lent = remoteAdmin.lent()
    const capabilities: RemoteCapability[] = [...LOCAL_CAPABILITIES, ...(screenEnabled() ? (['screen'] as const) : []), ...(macApps.length > 0 ? (['apps'] as const) : []), ...(terminalEnabled() ? (['terminal'] as const) : [])]
    return { paused: saved?.paused ?? false, workDir: saved?.workDir ?? join(homedir(), 'Rerun'), capabilities, adminSupported: adminSupported(), admin: lent, sudoPassword: Object.keys(lent).length > 0 ? sudoPassword() : null, macApps }
}

const host = new WorkerHost(
    () => ({ type: 'init', dataDir: join(app.getPath('userData'), 'computer'), appVersion: app.getVersion(), ptyFolder: terminalSupported() ? ptyFolder() : null, settings: localSettings(), links: workerLinks() }),
    message => receive(message),
    // Read when used: this module loads before index.ts points userData at the channel's own folder.
    () => join(app.getPath('userData'), 'computer', 'worker.log'),
)

const screen = () =>
    screenController({
        onEnded: (computerId, session, reason) => host.post({ type: 'screen.ended', computerId, session, reason }),
        onChange: () => {
            remoteAdmin.screenDriven(screen().current !== null)
            changed()
        },
    })

let macAppsInstance: MacApps | null = null

function macApps(): MacApps {
    macAppsInstance ??= new MacApps({
        request: (cmd, fields, timeoutMs) => appsHelper.request(cmd, fields, timeoutMs),
        icon: async path => {
            const { dataUrl } = await appsHelper.request('icon', { path })
            return typeof dataUrl === 'string' ? dataUrl : undefined
        },
        enabled: enabledMacApps,
        saveEnabled: list => void setLocal({ macApps: list }),
        automation: () => readSettings().remoteComputer?.macAutomation ?? {},
        saveAutomation: macAutomation => updateSettings({ remoteComputer: { ...readSettings().remoteComputer, macAutomation } }),
        openExternal: url => shell.openExternal(url),
        onChange: () => changed(),
        onMessageSent: text => messages.rememberSent(text),
    })
    return macAppsInstance
}

const appsHelper = new NativeHelper({ path: appsHelperPath, name: 'apps helper', onEvent: event => void (event.event === 'messages.changed' && messages.changed()) })

const messages = new MessageWatcher({
    request: (cmd, fields) => appsHelper.request(cmd, fields),
    cursors: () => readSettings().remoteComputer?.messageCursors ?? {},
    saveCursors: messageCursors => updateSettings({ remoteComputer: { ...readSettings().remoteComputer, messageCursors } }),
    namesAllowed: () => enabledMacApps().includes('contacts'),
    send: (computerId, message) => host.post({ type: 'message.received', computerId, message }),
})

async function answerApps(computerId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method === 'apps.call') return macApps().call(params)
    await macApps().refuseUnless('messages', permission => method === 'apps.chats' && permission === 'fullDiskAccess')
    return method === 'apps.chats' ? messages.chats() : messages.watch(computerId, messageWatchSchema.parse(params))
}

function answerOf(computerId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method === 'admin.sync') return remoteAdmin.sync(computerId)
    return method.startsWith('apps.') ? answerApps(computerId, method, params) : screen().handle(computerId, method, params)
}

function answerMain(id: string, computerId: string, method: string, params: Record<string, unknown>): void {
    void answerOf(computerId, method, params)
        .then(result => host.post({ type: 'main.answer', id, result }))
        .catch((err: unknown) => {
            const code: RemoteErrorCode = err instanceof ScreenFailure || err instanceof MacAppsFailure ? err.code : 'internal'
            host.post({ type: 'main.answer', id, error: { code, message: errorMessage(err) } })
        })
}

function receive(message: WorkerToMain): void {
    if (message.type === 'main.call') return answerMain(message.id, message.computerId, message.method, message.params)
    if (message.type === 'state') {
        const before = linkStates
        linkStates = new Map(message.links.map(state => [state.computerId, state]))
        for (const { computerId, status } of message.links) if (status === 'online' && before.get(computerId)?.status !== 'online') bestEffort(remoteAdmin.sync(computerId), 'remote-computer: reading Admin commands on the hub')
        if (screenSupported()) for (const state of message.links) if (state.status !== 'online') screen().linkGone(state.computerId)
    }
    if (message.type === 'message.acknowledged') return messages.acknowledged(message.computerId, message.messageId)
    if (message.type === 'revoked') forget(message.computerId)
    if (message.type === 'busy') setRunningJobs(message.runningJobs)
    changed()
}

// A job keeps the computer from sleeping on its own; a closed lid still does, and the job goes on
// when it wakes.
function setRunningJobs(count: number): void {
    runningJobs = count
    if (count > 0 && keepAwake === null) keepAwake = powerSaveBlocker.start('prevent-app-suspension')
    if (count === 0 && keepAwake !== null) {
        powerSaveBlocker.stop(keepAwake)
        keepAwake = null
    }
}

function suggestedName(): string {
    const name = hostname()
        .replace(/\.(local|lan|home)$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim()
    return (name || t('computer.defaultName')).slice(0, 100)
}

function remoteComputerState(): DesktopRemoteComputerState {
    const settings = localSettings()
    const links = readLinks()
    return {
        links: links.map(link => {
            const live = linkStates.get(link.computerId)
            return {
                computerId: link.computerId,
                name: link.name,
                handle: link.handle,
                workspaceId: link.workspaceId,
                workspaceName: link.workspaceName,
                hubOrigin: link.hubOrigin,
                linkedAt: link.linkedAt,
                status: live?.status ?? 'connecting',
                ...(live?.error ? { error: live.error } : {}),
            }
        }),
        paused: settings.paused,
        workDir: settings.workDir,
        // The keychain is only asked about once a link needs it.
        secureStorage: links.length === 0 || (links.every(link => link.encrypted) && keychainAvailable()),
        runningJobs,
        machine: { hostname: hostname(), os: shellPlatform(), arch: arch(), suggestedName: suggestedName() },
        screen: screenSupported() ? { enabled: screenEnabled(), permissions: screenPermissions(), session: screen().current } : null,
        // The keychain is asked about only once a link is there, as above.
        admin: links.length > 0 && adminSupported() ? { enabled: remoteAdmin.shownOn(), passwordSaved: sudoPassword() !== null, remoteAllowed: remoteAdmin.remoteAllowed } : null,
        macApps: links.length > 0 && macAppsSupported() ? macApps().state() : null,
        terminal: terminalSupported() ? { enabled: terminalEnabled() } : null,
    }
}

export function onRemoteComputerChange(listener: () => void): void {
    listeners.add(listener)
}

function changed(): void {
    const state = remoteComputerState()
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(IPC_EVENTS.remoteComputerState, state)
    for (const listener of listeners) listener()
}

function syncWorker(): void {
    if (readLinks().length === 0) {
        host.stop()
        linkStates = new Map()
        return
    }
    if (!host.running) host.start()
    else host.post({ type: 'links', links: workerLinks() })
}

// The sudo password and the terminals go with the last link: a later one, to any workspace, starts without them.
function forget(computerId: string): void {
    removeLink(computerId)
    messages.forget(computerId)
    linkStates.delete(computerId)
    remoteAdmin.forgetLink(computerId)
    if (readLinks().length === 0) {
        forgetSudoPassword()
        updateSettings({ remoteComputer: { ...readSettings().remoteComputer, admin: false, adminRemote: undefined, terminal: false } })
    }
    syncWorker()
}

export function hasLinkedComputers(): boolean {
    return readLinks().length > 0
}

function link(input: DesktopRemoteLinkInput): DesktopRemoteComputerState {
    const origin = currentServer()
    if (!origin) throw new Error('No server')
    const token = String(input?.token ?? '')
    if (!token.startsWith(REMOTE_COMPUTER_TOKEN_PREFIX) || token.length > 200) throw new Error('Invalid token')
    const computer = input.computer
    saveLink(
        {
            computerId: String(computer.id).slice(0, 64),
            name: String(computer.name).slice(0, 100),
            handle: String(computer.handle).slice(0, 32),
            workspaceId: Number(input.workspaceId) || 0,
            workspaceName: String(input.workspaceName ?? '').slice(0, 100),
            hubOrigin: origin,
            linkedAt: new Date().toISOString(),
        },
        token,
    )
    syncWorker()
    changed()
    return remoteComputerState()
}

// Told to the hub first, so the workspace stops offering the computer; forgotten here whatever the
// hub says, so a person can always cut the link from the computer itself.
async function unlink(computerId: string): Promise<DesktopRemoteComputerState> {
    const stored = readLinks().find(link => link.computerId === computerId)
    if (stored) {
        const token = tokenOf(stored)
        if (token) {
            await net
                .fetch(`${stored.hubOrigin}/api/remote-computers/unlink`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
                .catch(err => console.warn('[computer] the hub was not told of the unlink', err))
        }
        forget(computerId)
    }
    changed()
    return remoteComputerState()
}

function setLocal(patch: { paused?: boolean; workDir?: string; screen?: boolean; terminal?: boolean; macApps?: MacApp[] }): DesktopRemoteComputerState {
    const current = readSettings().remoteComputer ?? {}
    updateSettings({ remoteComputer: { ...current, ...patch } })
    if (patch.paused || !enabledMacApps().includes('messages')) messages.forgetAll()
    host.post({ type: 'settings', settings: localSettings() })
    changed()
    return remoteComputerState()
}

function setComputerPaused(paused: boolean): DesktopRemoteComputerState {
    if (paused && screenSupported()) screen().end('paused')
    return setLocal({ paused })
}

// Switched on here only, on the computer itself. The first time, macOS asks for both permissions.
function setScreen(enabled: boolean): DesktopRemoteComputerState {
    if (!screenSupported()) return remoteComputerState()
    if (enabled) askScreenPermissions()
    else screen().end('stopped')
    return setLocal({ screen: enabled })
}

const SCREEN_PERMISSIONS: DesktopScreenPermission[] = ['screenRecording', 'accessibility']

// The switch of this computer, for every workspace. Off forgets the password too, unless the person lets
// their other devices turn it back on.
function setAdmin(enabled: boolean): DesktopRemoteComputerState {
    if (!adminSupported()) return remoteComputerState()
    if (!enabled && !remoteAdmin.remoteAllowed) forgetSudoPassword()
    updateSettings({ remoteComputer: { ...readSettings().remoteComputer, admin: enabled } })
    remoteAdmin.switched()
    return toldTheHub()
}

// Allowed here only, on the computer itself.
function setAdminRemote(allowed: boolean): DesktopRemoteComputerState {
    if (!adminSupported()) return remoteComputerState()
    remoteAdmin.allowRemote(allowed)
    return toldTheHub()
}

function toldTheHub(): DesktopRemoteComputerState {
    remoteAdmin.syncAll()
    return remoteComputerState()
}

async function saveAdminPassword(password: string): Promise<DesktopAdminPasswordResult> {
    if (!(await saveSudoPassword(password))) return { ok: false, reason: 'wrong' }
    setLocal({})
    return { ok: true, state: toldTheHub() }
}

// What the other devices turned on goes with it: a password saved later starts from this computer again.
function forgetAdminPassword(): DesktopRemoteComputerState {
    forgetSudoPassword()
    return setAdminRemote(false)
}

// Switched on here only, on the computer itself, like the screen.
async function setMacApp(item: MacApp, enabled: boolean): Promise<DesktopRemoteComputerState> {
    if (!macAppsSupported() || !MAC_APPS.includes(item)) return remoteComputerState()
    await macApps().setEnabled(item, enabled)
    return remoteComputerState()
}

// Switched on here only, on the computer itself, like the screen.
function setTerminal(enabled: boolean): DesktopRemoteComputerState {
    return terminalSupported() ? setLocal({ terminal: enabled }) : remoteComputerState()
}

async function chooseWorkDir(window: BrowserWindow | null): Promise<DesktopRemoteComputerState> {
    const options = { title: t('computer.chooseFolder'), defaultPath: localSettings().workDir, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || !picked.filePaths[0]) return remoteComputerState()
    return setLocal({ workDir: picked.filePaths[0] })
}

export function registerRemoteComputerHandlers(): void {
    handle(IPC.remoteComputerGetState, ['app'], () => remoteComputerState())
    handle(IPC.remoteComputerLink, ['app'], (_event, input: DesktopRemoteLinkInput) => link(input))
    handle(IPC.remoteComputerUnlink, ['app'], (_event, computerId: string) => unlink(String(computerId)))
    handle(IPC.remoteComputerSetPaused, ['app'], (_event, paused: boolean) => setComputerPaused(paused === true))
    handle(IPC.remoteComputerChooseWorkDir, ['app'], event => chooseWorkDir(BrowserWindow.fromWebContents(event.sender)))
    handle(IPC.remoteComputerSetScreen, ['app'], (_event, enabled: boolean) => setScreen(enabled === true))
    handle(IPC.remoteComputerOpenScreenPermission, ['app'], (_event, permission: DesktopScreenPermission) => (SCREEN_PERMISSIONS.includes(permission) ? openScreenPermission(permission) : undefined))
    handle(IPC.remoteComputerSetAdmin, ['app'], (_event, enabled: boolean) => setAdmin(enabled === true))
    handle(IPC.remoteComputerSaveAdminPassword, ['app'], (_event, password: string) => saveAdminPassword(String(password)))
    handle(IPC.remoteComputerForgetAdminPassword, ['app'], () => forgetAdminPassword())
    handle(IPC.remoteComputerSetAdminRemote, ['app'], (_event, allowed: boolean) => setAdminRemote(allowed === true))
    handle(IPC.remoteComputerSetMacApp, ['app'], (_event, item: MacApp, enabled: boolean) => setMacApp(item, enabled === true))
    handle(IPC.remoteComputerOpenMacAppPermission, ['app'], (_event, permission: MacPermission) => (macAppsSupported() && MAC_PERMISSIONS.includes(permission) ? macApps().openPermission(permission) : undefined))
    handle(IPC.remoteComputerSetTerminal, ['app'], (_event, enabled: boolean) => setTerminal(enabled === true))
    handle(IPC.localScreenStop, ['local'], () => screen().end('stopped'))
    handle(IPC.localScreenOverlay, ['local'], event => overlayMessageFor(event.sender))
}

export function startRemoteComputer(): void {
    syncWorker()
}

let quitConfirmed = false

// Quitting stops the jobs this computer runs for the coworkers: the person is asked first. Closing
// the window does not quit, so it never asks.
export function confirmQuitWithJobs(): boolean {
    if (quitConfirmed || runningJobs === 0) return true
    const answer = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: [t('computer.quitAnyway'), t('computer.keepRunning')],
        defaultId: 1,
        cancelId: 1,
        message: t('computer.quitWithJobs', { count: runningJobs }),
        detail: t('computer.quitWithJobsDetail'),
    })
    quitConfirmed = answer === 0
    return quitConfirmed
}

export function stopRemoteComputer(): void {
    host.stop()
    remoteAdmin.stop()
    messages.stop()
    setRunningJobs(0)
}

// The computer's lines in the tray menu: how it is doing, and the pause.
export function remoteComputerTrayItems(): MenuItemConstructorOptions[] {
    if (readLinks().length === 0) return []
    const state = remoteComputerState()
    const online = state.links.some(link => link.status === 'online')
    const status = state.paused ? t('computer.trayPaused') : state.runningJobs > 0 ? t('computer.trayJobs', { count: state.runningJobs }) : online ? t('computer.trayOnline') : t('computer.trayOffline')
    const driving = state.screen?.session
    return [
        { label: status, enabled: false },
        ...(driving ? [{ label: t('computer.stopScreen'), accelerator: 'Control+Alt+Escape', click: () => screen().end('stopped') }] : []),
        { label: state.paused ? t('computer.resume') : t('computer.pause'), click: () => setComputerPaused(!state.paused) },
        { type: 'separator' as const },
    ]
}
