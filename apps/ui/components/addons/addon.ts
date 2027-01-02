import { AtSign, CalendarIcon, MailIcon, MessageCircle, MessageSquareIcon, ReplyIcon, TerminalIcon, UserCheck, UserPlus } from '@/lib/icons'
import { COWORKER_APP_SLUGS } from '@/lib/apps/types'
import { ADDON_EVENTS as EVENTS, ADDON_SLUGS, FOREMAN_AGENT_ID, type AddonEventKey, type AddonRateKey, type AddonSlug, type CoworkerMailLevel, type MachineSize } from '@rerun/contracts'
import type { ComponentType } from 'react'

export { ADDON_SLUGS, type AddonEventKey, type AddonSlug }

export type AddonEvent = { key: AddonEventKey; icon: ComponentType<{ className?: string }> }

const EVENT_ICONS: Record<AddonEventKey, AddonEvent['icon']> = {
    message: MessageSquareIcon,
    invitationReceived: UserPlus,
    invitationAccepted: UserCheck,
    mail: MailIcon,
    meetingInvite: CalendarIcon,
    dm: MessageCircle,
    mention: AtSign,
    thread: ReplyIcon,
    reply: ReplyIcon,
    command: TerminalIcon,
}

export const ADDON_EVENTS = Object.fromEntries(ADDON_SLUGS.map(slug => [slug, EVENTS[slug].map(key => ({ key, icon: EVENT_ICONS[key] }))])) as Record<AddonSlug, AddonEvent[]>

// In Slack and Telegram the account is the coworker itself, its own app or bot: its connection already
// says who uses the add-on.
export const COWORKER_IS_ACCOUNT: readonly AddonSlug[] = COWORKER_APP_SLUGS

export type AddonAccountStatus = 'connected' | 'signedOut' | 'paused' | 'connecting'

// `name`: null for an account its provider gave no name. `locked`: it may not be disconnected here.
export type AddonAccount = { id: string; name: string | null; status: AddonAccountStatus; coworkerId?: string; locked?: boolean }

// A Slack channel or a Telegram group one account, the coworker's own app or bot, is in.
export type AddonPlace = { id: string; name: string; accountId: string }

export type AddonCoworker = {
    id: string
    name: string
    // The account it acts with, for an add-on that has accounts: a coworker holding two is on two rows.
    accountId?: string
    // Its own address.
    detail?: string
    events: AddonEventKey[]
    // The places it answers in; null for all of them.
    places?: string[] | null
    mail?: 'open' | 'strict'
    // A meeting invitation comes by mail: with its address switched off, none does.
    unreached?: boolean
    // The caller may not change what this coworker does.
    locked?: boolean
}

export type AddonMember = Pick<AddonCoworker, 'id' | 'name' | 'locked'>

// A WhatsApp number the team shares: who answers its senders, and how many coworkers read only a part of it.
export type AddonNumber = { accountId: string; senders: number; others: 'everyone' | 'nobody' | { name: string }; limited: number }

type AddonRules = {
    askBeforePosting?: boolean
    receivesMail?: boolean
    numbers?: AddonNumber[]
    callsAtOnce?: { calls: number; machine: MachineSize }
}

export type AddonCost = { kind: 'free' } | { kind: 'included' } | { kind: 'monthly'; slot: 'linkedin_slot' | 'whatsapp_slot'; unit: 'account' | 'number' } | { kind: 'credits'; rates: { key: AddonRateKey; credits: number }[] }

export type AddonView = {
    slug: AddonSlug
    connected: boolean
    // Read from the workspace's machine, which has not answered yet, or is off.
    machine?: 'loading' | 'off'
    // What it runs on when that is not an account: the email domain, the call platforms.
    base?: string
    accounts: AddonAccount[]
    everyCoworker?: boolean
    coworkers: AddonCoworker[]
    // Every coworker of the workspace, to pick who uses it.
    team: AddonMember[]
    places?: AddonPlace[]
    rules: AddonRules
    // Null for a workspace its organization pays for.
    cost: AddonCost | null
    // What the caller's role may only read.
    locked?: { connection?: boolean; rules?: boolean }
}

export const byAddonOrder = (a: Pick<AddonView, 'slug'>, b: Pick<AddonView, 'slug'>) => ADDON_SLUGS.indexOf(a.slug) - ADDON_SLUGS.indexOf(b.slug)

// Answers whether the change was kept, where the caller waits for it.
export type AddonChange = (next: AddonView) => void | Promise<boolean>
export type AddonBlockProps = { addon: AddonView; onChange: AddonChange }

type AddonRow = Pick<AddonCoworker, 'id' | 'accountId'>

export const rowKey = ({ id, accountId }: AddonRow) => (accountId ? `${id}:${accountId}` : id)

export function withCoworker(addon: AddonView, row: AddonRow, change: Partial<AddonCoworker>): AddonView {
    return { ...addon, coworkers: addon.coworkers.map(coworker => (rowKey(coworker) === rowKey(row) ? { ...coworker, ...change } : coworker)) }
}

export function withEvent(addon: AddonView, row: AddonRow, event: AddonEventKey, on: boolean): AddonView {
    const coworker = addon.coworkers.find(item => rowKey(item) === rowKey(row))
    if (!coworker) return addon
    const others = coworker.events.filter(key => key !== event)
    return withCoworker(addon, row, { events: on ? [...others, event] : others })
}

export const mailLevelOf = ({ events, mail }: Pick<AddonCoworker, 'events' | 'mail'>): CoworkerMailLevel => (events.includes('mail') ? (mail ?? 'open') : 'off')

// Switched off, a coworker keeps the level it takes back once on again.
const atMailLevel = (level: CoworkerMailLevel): Partial<AddonCoworker> => (level === 'off' ? { events: [] } : { events: ['mail'], mail: level })

export function withMailLevel(addon: AddonView, row: AddonRow, level: CoworkerMailLevel): AddonView {
    return withCoworker(addon, row, atMailLevel(level))
}

// The coworkers the caller may not change stay as they are.
export function withMailLevelForAll(addon: AddonView, level: CoworkerMailLevel): AddonView {
    return { ...addon, coworkers: addon.coworkers.map(coworker => (coworker.locked ? coworker : { ...coworker, ...atMailLevel(level) })) }
}

// Gives back the levels `before` held, on the coworkers still on the one set for all: what was changed since stays.
export function withMailLevelsBack(addon: AddonView, before: AddonView, setForAll: CoworkerMailLevel): AddonView {
    const was = new Map(before.coworkers.map(coworker => [rowKey(coworker), coworker]))
    const back = (coworker: AddonCoworker) => {
        const own = was.get(rowKey(coworker))
        return own && !coworker.locked && mailLevelOf(coworker) === setForAll ? { ...coworker, events: own.events, mail: own.mail } : coworker
    }
    return { ...addon, coworkers: addon.coworkers.map(back) }
}

// The level every coworker is on, or null when they differ.
export function sharedMailLevel({ coworkers }: AddonView): CoworkerMailLevel | null {
    const levels = new Set(coworkers.map(mailLevelOf))
    return levels.size === 1 ? [...levels][0] : null
}

// A coworker who joins wakes on nothing yet: each event is switched on for it.
export function withMember(addon: AddonView, member: AddonMember, on: boolean, accountId?: string): AddonView {
    const others = addon.coworkers.filter(coworker => rowKey(coworker) !== rowKey({ id: member.id, accountId }))
    return { ...addon, coworkers: on ? [...others, { ...member, accountId, events: [] }] : others }
}

const holds = (addon: AddonView, coworkerId: string) => addon.coworkers.some(coworker => coworker.id === coworkerId)

/** The add-ons a coworker works with: the ones it holds an account of, and the ones every coworker has. */
export function addonsOf(addons: AddonView[], coworkerId: string): AddonView[] {
    return addons.filter(addon => addon.connected && !addon.machine && holds(addon, coworkerId))
}

/**
 * The add-ons whose events may wake a coworker, connected or not. The Chief of Staff has no Slack app nor
 * Telegram bot of its own to be given: it keeps the one it already holds.
 */
export function addonsWaking(addons: AddonView[], coworkerId: string): AddonView[] {
    return addons.filter(addon => ADDON_EVENTS[addon.slug].length > 0 && (coworkerId !== FOREMAN_AGENT_ID || !COWORKER_IS_ACCOUNT.includes(addon.slug) || holds(addon, coworkerId)))
}
