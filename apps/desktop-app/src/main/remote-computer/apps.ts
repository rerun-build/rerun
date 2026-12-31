import { errorMessage, MAC_APP_LABELS, MAC_APP_PERMISSIONS, MAC_APPS, macAppCallSchema, macAppOfAction, type DesktopMacAppState, type MacApp, type MacPermission, type RemoteErrorCode } from '@rerun/contracts'

// The apps of this Mac a coworker may use (Reminders, Notes, Messages, Mail, Contacts, Calendar),
// each switched on here only, by the person, like the screen. The native helper
// (`native/mac/apps-helper`) reads the permissions macOS gave Rerun and does the work.

export class MacAppsFailure extends Error {
    constructor(
        readonly code: RemoteErrorCode,
        message: string,
    ) {
        super(message)
    }
}

const MAC_APP_BUNDLES: Record<MacApp, string> = {
    reminders: '/System/Applications/Reminders.app',
    notes: '/System/Applications/Notes.app',
    messages: '/System/Applications/Messages.app',
    mail: '/System/Applications/Mail.app',
    contacts: '/System/Applications/Contacts.app',
    calendar: '/System/Applications/Calendar.app',
}

const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_'

export const MAC_PERMISSION_PANES: Record<MacPermission, string> = {
    reminders: `${PRIVACY}Reminders`,
    calendars: `${PRIVACY}Calendars`,
    contacts: `${PRIVACY}Contacts`,
    automation: `${PRIVACY}Automation`,
    fullDiskAccess: `${PRIVACY}AllFiles`,
}

type AutomatedApp = 'notes' | 'mail' | 'messages'
const AUTOMATED: readonly AutomatedApp[] = ['notes', 'mail', 'messages']

// What the helper says macOS allows. `automation` per app: null while the app is not running, which
// is when macOS will not tell.
type HelperStatus = { reminders: boolean; calendars: boolean; contacts: boolean; fullDiskAccess: boolean; automation: Partial<Record<AutomatedApp, boolean | null>> }

export type MacAppsDeps = {
    request: (cmd: string, fields?: Record<string, unknown>, timeoutMs?: number) => Promise<Record<string, unknown>>
    icon: (path: string) => Promise<string | undefined>
    enabled: () => MacApp[]
    saveEnabled: (apps: MacApp[]) => void
    // The last Automation answer macOS gave per app, kept across restarts: it only answers about a running app.
    automation: () => Partial<Record<AutomatedApp, boolean>>
    saveAutomation: (known: Partial<Record<AutomatedApp, boolean>>) => void
    openExternal: (url: string) => Promise<void>
    onChange: () => void
    onMessageSent?: (text: string) => void
}

const CALL_TIMEOUT_MS = 40_000
// Asking waits for the person to answer the system's prompt.
const ASK_TIMEOUT_MS = 130_000

const PERMISSION_LABELS: Record<MacPermission, string> = { reminders: 'Reminders', calendars: 'Calendars', contacts: 'Contacts', automation: 'Automation', fullDiskAccess: 'Full Disk Access' }

export class MacApps {
    private status: HelperStatus | null = null
    private icons: Partial<Record<MacApp, string>> = {}
    private refreshing: Promise<void> | null = null

    constructor(private readonly deps: MacAppsDeps) {
        void this.loadIcons()
    }

    private async loadIcons(): Promise<void> {
        const entries = await Promise.all(MAC_APPS.map(async app => [app, await this.deps.icon(MAC_APP_BUNDLES[app]).catch(() => undefined)] as const))
        this.icons = Object.fromEntries(entries.filter(([, icon]) => icon))
        this.deps.onChange()
    }

    private granted(app: MacApp): Partial<Record<MacPermission, boolean>> {
        const status = this.status
        const known = this.deps.automation()
        const of = (permission: MacPermission): boolean => {
            if (!status) return false
            if (permission !== 'automation') return status[permission]
            const automated = app as AutomatedApp
            return status.automation[automated] ?? known[automated] ?? false
        }
        return Object.fromEntries(MAC_APP_PERMISSIONS[app].map(permission => [permission, of(permission)]))
    }

    // As the settings show it, read again in the background: a permission turned on in System
    // Settings shows once the app looks again (each time its window comes back).
    state(): DesktopMacAppState[] {
        void this.refresh()
        const enabled = new Set(this.deps.enabled())
        return MAC_APPS.map(app => ({ app, enabled: enabled.has(app), granted: this.granted(app), ...(this.icons[app] ? { icon: this.icons[app] } : {}) }))
    }

    refresh(): Promise<void> {
        this.refreshing ??= this.deps
            .request('status')
            .then(answer => {
                const next = answer as unknown as HelperStatus
                const known = { ...this.deps.automation() }
                for (const app of AUTOMATED) if (typeof next.automation?.[app] === 'boolean') known[app] = next.automation[app]
                if (JSON.stringify(known) !== JSON.stringify(this.deps.automation())) this.deps.saveAutomation(known)
                const changed = JSON.stringify(next) !== JSON.stringify(this.status)
                this.status = next
                if (changed) this.deps.onChange()
            })
            .catch(err => console.warn('[mac-apps] status', err))
            .finally(() => (this.refreshing = null))
        return this.refreshing
    }

    // On here only. The first time, macOS shows its own prompt for what the app needs.
    async setEnabled(app: MacApp, enabled: boolean): Promise<void> {
        const others = this.deps.enabled().filter(item => item !== app)
        this.deps.saveEnabled(enabled ? [...others, app] : others)
        if (!enabled) return
        await this.deps.request('ask', { app }, ASK_TIMEOUT_MS).catch(err => console.warn('[mac-apps] ask', err))
        await this.refresh()
    }

    openPermission(permission: MacPermission): Promise<void> {
        return this.deps.openExternal(MAC_PERMISSION_PANES[permission])
    }

    // An app switched off, or a permission it cannot do without that macOS has not given, is refused with
    // what the person has to do, in the words the coworker reads.
    async refuseUnless(app: MacApp, needs: (permission: MacPermission) => boolean): Promise<void> {
        if (!this.deps.enabled().includes(app)) throw new MacAppsFailure('capability_off', `${MAC_APP_LABELS[app]} is off on this Mac: its owner turns it on in Rerun › My account › This computer.`)
        await this.refresh()
        const granted = this.granted(app)
        const blocking = MAC_APP_PERMISSIONS[app].filter(permission => !granted[permission] && needs(permission))
        if (blocking.length > 0) throw new MacAppsFailure('permission', `${blocking.map(permission => PERMISSION_LABELS[permission]).join(' and ')} is off for Rerun on this Mac: its owner turns it on in System Settings › Privacy & Security.`)
    }

    // One `apps.call` of an engine.
    async call(params: Record<string, unknown>): Promise<{ data: unknown }> {
        const parsed = macAppCallSchema.safeParse(params.call)
        if (!parsed.success) throw new MacAppsFailure('invalid', 'Invalid apps.call request.')
        // Automation is asked by macOS on the first script; the others have to be given beforehand.
        await this.refuseUnless(macAppOfAction(parsed.data.action), permission => permission !== 'automation' && (permission !== 'fullDiskAccess' || parsed.data.action !== 'messages.send'))
        try {
            const answer = await this.deps.request('call', { call: parsed.data }, CALL_TIMEOUT_MS)
            if (parsed.data.action === 'messages.send') this.deps.onMessageSent?.(parsed.data.text)
            return { data: answer.data }
        } catch (err) {
            const message = errorMessage(err)
            throw new MacAppsFailure(/is off for Rerun/.test(message) ? 'permission' : 'internal', message)
        }
    }
}
