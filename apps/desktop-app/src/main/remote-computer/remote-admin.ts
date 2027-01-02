import { bestEffort, isLive, remoteAdminAnswerSchema, type RemoteAdminChange, type RemoteAdminOrder, type RemoteAdminReport } from '@rerun/contracts'
import type { AdminCheck, LentAdmin, WorkerLink } from '../../shared/remote-worker'

// Admin commands as their owner steers them: the switch of this computer, for every workspace, and the
// orders they give from another device, each for the workspace it was given in. An order is read on the
// hub with the token of the link, never taken from the engine. The last gesture wins, here or there.

// `change`: the last order dealt with. `order`: what it said, while it stands over the switch.
type AdminLink = { change: number; order?: RemoteAdminChange }

// `since`: when the person let their other devices turn it on, null while they do not. `switchedAt`: when
// they last used the switch here. Both in ms: an order given before them is out of date.
export type RemoteAdminSettings = { since: number | null; switchedAt: number; links: Record<string, AdminLink> }

export type RemoteAdminDeps = {
    links: () => WorkerLink[]
    // The switch of this computer.
    switchedOn: () => boolean
    hasPassword: () => boolean
    forgetPassword: () => void
    read: () => RemoteAdminSettings | undefined
    save: (settings: RemoteAdminSettings) => void
    // What is lent changed: the worker and the windows hear of it before the hub does.
    onChange: () => void
    fetch: typeof fetch
    now?: () => number
}

const HUB_TIMEOUT_MS = 5_000
// An order read, then what it changed reported: one more round when another order came in between.
const MAX_ROUNDS = 3
// The longest a timer of Node holds is about 24 days.
const MAX_TIMER_MS = 24 * 60 * 60_000
const SCREEN_SPANS_KEPT = 50

const NOTHING_SET: RemoteAdminSettings = { since: null, switchedAt: 0, links: {} }

export class RemoteAdmin {
    private readonly queues = new Map<string, Promise<unknown>>()
    private screenSpans: { from: number; to: number | null }[] = []
    private endTimer: NodeJS.Timeout | null = null

    constructor(private readonly deps: RemoteAdminDeps) {}

    private now(): number {
        return (this.deps.now ?? Date.now)()
    }

    private settings(): RemoteAdminSettings {
        return this.deps.read() ?? NOTHING_SET
    }

    get remoteAllowed(): boolean {
        return this.settings().since !== null
    }

    // What a workspace may use now. `remote`: lent from another device, so only as long as the hub says so.
    private lentTo(computerId: string): { until: string | null; remote: boolean } | null {
        if (!this.deps.hasPassword()) return null
        const order = this.settings().links[computerId]?.order
        if (!order) return this.deps.switchedOn() ? { until: null, remote: false } : null
        return order.on && isLive(order.until, new Date(this.now())) ? { until: order.until, remote: true } : null
    }

    lent(): LentAdmin {
        return Object.fromEntries(this.deps.links().flatMap(({ computerId }) => {
            const lent = this.lentTo(computerId)
            return lent ? [[computerId, { until: lent.until }]] : []
        }))
    }

    // The switch as this computer shows it: on while any workspace may use it, so that off means off everywhere.
    shownOn(): boolean {
        return this.deps.hasPassword() ? Object.keys(this.lent()).length > 0 : this.deps.switchedOn()
    }

    // The switch was used here: it stands for every workspace, over whatever was given from elsewhere.
    switched(): void {
        this.save({ ...this.settings(), switchedAt: this.now(), links: this.withoutOrders(() => true) })
    }

    // No longer allowed: what was turned on from elsewhere goes off, what was turned off stays so. With the
    // switch here off too, nothing can use the password any more: it is forgotten.
    allowRemote(allowed: boolean): void {
        if (!allowed && !this.deps.switchedOn()) this.deps.forgetPassword()
        this.save({ ...this.settings(), since: allowed ? this.now() : null, ...(allowed ? {} : { links: this.withoutOrders(order => order.on) }) })
    }

    forgetLink(computerId: string): void {
        const { [computerId]: _gone, ...links } = this.settings().links
        this.deps.save({ ...this.settings(), links })
    }

    // A coworker drives this screen: a yes given meanwhile may be its own click.
    screenDriven(driven: boolean): void {
        const last = this.screenSpans.at(-1)
        const open = last !== undefined && last.to === null
        if (driven === open) return
        if (driven) this.screenSpans = [...this.screenSpans, { from: this.now(), to: null }].slice(-SCREEN_SPANS_KEPT)
        else {
            last!.to = this.now()
            this.syncAll()
        }
    }

    // Reads the hub, deals with the order waiting there and reports what this computer now does. Answers
    // whether this workspace may run sudo right now: what was lent from elsewhere needs the hub's word.
    sync(computerId: string): Promise<AdminCheck> {
        const turn = (this.queues.get(computerId) ?? Promise.resolve()).catch(() => undefined).then(() => this.syncNow(computerId))
        this.queues.set(computerId, turn)
        return turn
    }

    syncAll(): void {
        for (const { computerId } of this.deps.links()) bestEffort(this.sync(computerId), 'remote-admin: sync failed')
    }

    stop(): void {
        if (this.endTimer) clearTimeout(this.endTimer)
        this.endTimer = null
    }

    private async syncNow(computerId: string): Promise<AdminCheck> {
        const link = this.deps.links().find(item => item.computerId === computerId)
        if (!link) return { on: false }
        const heard = await this.exchange(link)
        this.watchTheEnd()
        const lent = this.lentTo(computerId)
        if (!lent) return { on: false }
        return lent.remote && !heard ? { on: false, unchecked: true } : { on: true }
    }

    // True once the hub has no order left that this computer has not dealt with.
    private async exchange(link: WorkerLink): Promise<boolean> {
        for (let round = 0; round < MAX_ROUNDS; round++) {
            const askedAt = this.now()
            const answer = await this.report(link)
            if (!answer) return false
            if (!answer.order) return true
            this.deal(link.computerId, answer.order, { from: askedAt - answer.order.ageMs, to: this.now() - answer.order.ageMs })
        }
        return false
    }

    private async report(link: WorkerLink) {
        const lent = this.lentTo(link.computerId)
        const body: RemoteAdminReport = { ready: this.deps.hasPassword() && this.remoteAllowed, on: lent !== null, until: lent?.until ?? null, applied: this.settings().links[link.computerId]?.change ?? 0 }
        try {
            const response = await this.deps.fetch(`${link.hubOrigin}/api/remote-computers/admin`, {
                method: 'POST',
                headers: { authorization: `Bearer ${link.token}`, 'content-type': 'application/json' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(HUB_TIMEOUT_MS),
            })
            return response.ok ? (remoteAdminAnswerSchema.safeParse(await response.json()).data ?? null) : null
        } catch {
            return null
        }
    }

    // `given`: when the order was given, on this computer's clock, give or take the time of the call.
    private deal(computerId: string, { change, on, until }: RemoteAdminOrder, given: { from: number; to: number }): void {
        const settings = this.settings()
        const before = settings.links[computerId]
        const accepted = given.to >= settings.switchedAt && (!on || (this.deps.hasPassword() && settings.since !== null && given.to >= settings.since && !this.screenDrivenDuring(given)))
        this.save({ ...settings, links: { ...settings.links, [computerId]: accepted ? { change, order: { on, until } } : { ...before, change } } })
    }

    private screenDrivenDuring({ from, to }: { from: number; to: number }): boolean {
        return this.screenSpans.some(span => span.from <= to && (span.to === null || span.to >= from))
    }

    private withoutOrders(dropped: (order: RemoteAdminChange) => boolean): Record<string, AdminLink> {
        return Object.fromEntries(Object.entries(this.settings().links).map(([id, link]) => [id, link.order && dropped(link.order) ? { change: link.change } : link]))
    }

    private save(settings: RemoteAdminSettings): void {
        this.deps.save(settings)
        this.deps.onChange()
        this.watchTheEnd()
    }

    // The worker checks the end itself before each command: this is for the engines and the hub to hear of it.
    private watchTheEnd(): void {
        this.stop()
        const ends = Object.values(this.lent()).flatMap(({ until }) => (until ? [Date.parse(until)] : []))
        if (ends.length === 0) return
        this.endTimer = setTimeout(() => {
            this.deps.onChange()
            this.syncAll()
            this.watchTheEnd()
        }, Math.min(MAX_TIMER_MS, Math.max(0, Math.min(...ends) - this.now()) + 1))
        this.endTimer.unref?.()
    }
}
