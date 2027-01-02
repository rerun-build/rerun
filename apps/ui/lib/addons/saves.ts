import { addonEventKeySchema, ADDONS_LENT, isLentAddon, PAID_APP_SLUGS, setAddonMailLevelsSchema } from '@rerun/contracts'
import { z } from 'zod'

import { mailLevelOf, rowKey, type AddonCoworker, type AddonView } from '@/components/addons/addon'

// What one change of the page asks the hub to save. The page hands back the whole add-on as it should
// be: compared with the one before, it gives the settings that moved and nothing else.

const coworkerId = z.string().min(1).max(64)
const accountId = z.string().min(1).max(128)

export const addonSaveSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('member'), addon: z.enum(ADDONS_LENT), coworkerId, accountId, on: z.boolean() }),
    z.object({ kind: z.literal('events'), addon: z.enum(PAID_APP_SLUGS), coworkerId, accountId, events: z.array(addonEventKeySchema).max(10) }),
    z.object({ kind: z.literal('places'), coworkerId, accountId, places: z.array(z.string().min(1).max(200)).max(500).nullable() }),
    z.object({ kind: z.literal('mail'), coworkerId, level: z.enum(['on', 'off', 'open', 'strict']) }),
    setAddonMailLevelsSchema.extend({ kind: z.literal('mailLevels') }),
    z.object({ kind: z.literal('askBeforePosting'), addon: z.enum(ADDONS_LENT), accountId, on: z.boolean() }),
    z.object({ kind: z.literal('calls'), coworkerId, on: z.boolean() }),
])
export type AddonSave = z.infer<typeof addonSaveSchema>

// `receivesMail` is the workspace's own switch, with an action and a right of its own.
export type AddonChanges = { saves: AddonSave[]; receivesMail?: boolean }

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(item => b.includes(item))
const samePlaces = (a: string[] | null | undefined, b: string[] | null | undefined) => (a && b ? sameList(a, b) : (a ?? null) === (b ?? null))

function rowSaves({ slug }: AddonView, before: AddonCoworker, after: AddonCoworker): AddonSave[] {
    const moved = !sameList(before.events, after.events)
    if (slug === 'email') {
        const level = mailLevelOf(after)
        if (level === mailLevelOf(before)) return []
        if (level !== 'off') return [{ kind: 'mail', coworkerId: after.id, level: after.mail ?? 'on' }]
        // The hub remembers the level an address is on when it is switched off: another one is set first.
        const remembered = after.mail && after.mail !== before.mail ? [{ kind: 'mail' as const, coworkerId: after.id, level: after.mail }] : []
        return [...remembered, { kind: 'mail', coworkerId: after.id, level }]
    }
    if (slug === 'meetings') return moved ? [{ kind: 'calls', coworkerId: after.id, on: after.events.includes('meetingInvite') }] : []
    if (slug === 'x' || !after.accountId) return []
    return [
        ...(moved ? [{ kind: 'events' as const, addon: slug, coworkerId: after.id, accountId: after.accountId, events: after.events }] : []),
        ...(samePlaces(before.places, after.places) ? [] : [{ kind: 'places' as const, coworkerId: after.id, accountId: after.accountId, places: after.places ?? null }]),
    ]
}

function memberSaves(addon: AddonView, rows: AddonCoworker[], on: boolean): AddonSave[] {
    const { slug } = addon
    if (!isLentAddon(slug)) return []
    return rows.flatMap(row => (row.accountId ? [{ kind: 'member' as const, addon: slug, coworkerId: row.id, accountId: row.accountId, on }] : []))
}

function askSaves({ slug, accounts, rules }: AddonView, before: AddonView): AddonSave[] {
    const on = rules.askBeforePosting
    if (on === undefined || on === before.rules.askBeforePosting || !isLentAddon(slug)) return []
    return accounts.map(account => ({ kind: 'askBeforePosting', addon: slug, accountId: account.id, on }))
}

type MailSave = Extract<AddonSave, { kind: 'mail' }>

function mailAtOnce(saves: MailSave[]): AddonSave[] {
    const levels = saves.flatMap(({ coworkerId, level }) => (level === 'on' ? [] : [{ coworkerId, level }]))
    if (levels.length < 2) return saves
    return [...saves.filter(save => save.level === 'on'), { kind: 'mailLevels', levels }]
}

// Several coworkers at once go in one save: the hub then tries each, whatever it answers for another. It tries
// them side by side, so the second level of a coworker waits for a save of its own.
function groupMail(saves: AddonSave[]): AddonSave[] {
    const mails = saves.filter(save => save.kind === 'mail')
    const isFirst = (save: MailSave) => mails.find(({ coworkerId }) => coworkerId === save.coworkerId) === save
    return [...saves.filter(save => save.kind !== 'mail'), ...mailAtOnce(mails.filter(isFirst)), ...mailAtOnce(mails.filter(save => !isFirst(save)))]
}

export function addonChanges(before: AddonView, after: AddonView): AddonChanges {
    const was = new Map(before.coworkers.map(row => [rowKey(row), row]))
    const is = new Set(after.coworkers.map(rowKey))
    const saves = [
        ...askSaves(after, before),
        ...memberSaves(after, before.coworkers.filter(row => !is.has(rowKey(row))), false),
        ...memberSaves(after, after.coworkers.filter(row => !was.has(rowKey(row))), true),
        ...after.coworkers.flatMap(row => {
            const own = was.get(rowKey(row))
            return own ? rowSaves(after, own, row) : row.events.length ? rowSaves(after, { ...row, events: [] }, row) : []
        }),
    ]
    return { saves: groupMail(saves), ...(after.rules.receivesMail === before.rules.receivesMail ? {} : { receivesMail: after.rules.receivesMail }) }
}
