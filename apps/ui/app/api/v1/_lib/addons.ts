import { ADDON_EVENTS, addonSlugSchema, FOREMAN_AGENT_ID, isLentAddon, type AddonSlug, type AddonSummary, type SetAddonCoworkerInput, type SetAddonEventsInput, type SetAddonMailLevelsInput } from '@rerun/contracts'

import { ApiError } from '@/app/api/v1/_lib/api-route'
import { agentRef } from '@/app/api/v1/_lib/paid-app'
import { mailLevelOf, type AddonView } from '@/components/addons/addon'
import type { AddonSave } from '@/lib/addons/saves'
import { refusal } from '@/lib/i18n/action-error'

type CoworkerPath = { addon: string; id: string }

const notFound = () => new ApiError(404, refusal('notFound'))

function addonOf(slug: string): AddonSlug {
    const parsed = addonSlugSchema.safeParse(slug)
    if (!parsed.success) throw notFound()
    return parsed.data
}

// An account is lent to anyone; Teams takes the coworkers, never the Chief of Staff.
function joinable(slug: AddonSlug, team: AddonView['team']): AddonView['team'] {
    if (slug === 'teams') return team.filter(member => member.id !== FOREMAN_AGENT_ID)
    return isLentAddon(slug) ? team : []
}

/** What the phone shows of an add-on: its rules stay on the web, and a monthly amount is the store's to say. */
export function addonSummary({ slug, connected, machine, accounts, everyCoworker, coworkers, team, rules, cost }: AddonView): AddonSummary {
    return {
        slug,
        connected,
        machine: machine ?? null,
        accounts: accounts.map(({ id, name, status }) => ({ id, name, status })),
        everyCoworker: !!everyCoworker,
        coworkers: coworkers.map(({ id, name, locked, accountId, detail, events, unreached, mail }) => ({ id, name, locked: !!locked, accountId: accountId ?? null, detail: detail ?? null, events, unreached: !!unreached, mailLevel: slug === 'email' ? mailLevelOf({ events, mail }) : null })),
        team: joinable(slug, team).map(({ id, name, locked }) => ({ id, name, locked: !!locked })),
        receivesMail: rules.receivesMail ?? null,
        cost: cost && { kind: cost.kind, rates: cost.kind === 'credits' ? cost.rates : [] },
    }
}

export function memberSave({ addon, id }: CoworkerPath, { accountId, on }: SetAddonCoworkerInput): AddonSave {
    const slug = addonOf(addon)
    if (!isLentAddon(slug)) throw notFound()
    return { kind: 'member', addon: slug, coworkerId: agentRef(id), accountId, on }
}

export function eventsSave({ addon, id }: CoworkerPath, { accountId, events: asked }: SetAddonEventsInput): AddonSave {
    const slug = addonOf(addon)
    const coworkerId = agentRef(id)
    const events = asked.filter(event => ADDON_EVENTS[slug].includes(event))
    if (slug === 'email') return { kind: 'mail', coworkerId, level: events.length > 0 ? 'on' : 'off' }
    if (slug === 'meetings') return { kind: 'calls', coworkerId, on: events.length > 0 }
    if (slug === 'x' || !accountId) throw notFound()
    return { kind: 'events', addon: slug, coworkerId, accountId, events }
}

export const mailLevelsSave = ({ levels }: SetAddonMailLevelsInput): AddonSave => ({ kind: 'mailLevels', levels: levels.map(({ coworkerId, level }) => ({ coworkerId: agentRef(coworkerId), level })) })
