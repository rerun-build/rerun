
import { saveAddonAction } from '@/app/api/_actions/addons.actions'
import { disconnectAppConnectionAction } from '@/app/api/_actions/apps.actions'
import { saveWorkspaceInboundMailAction } from '@/app/api/_actions/coworker-email.actions'
import { withCoworker, withMailLevel, withMember, type AddonView } from '@/components/addons/addon'
import type { BootParts } from '@/app/api/bootstrap/parts'
import type { AddonSave } from '@/lib/addons/saves'
import { isAppSlug, isCoworkerAppSlug } from '@/lib/apps/types'
import { answering, type DemoBackend } from '@/lib/demo/backend'

import { AGENTS } from './northwind'

// The add-ons of Northwind: LinkedIn for two coworkers, a mailbox each, calls joined on invitation.

const TEAM = AGENTS.map(({ id, name }) => ({ id, name }))
const DOMAIN = 'northwind.example'
const LINKEDIN_ACCOUNT = 'northwind-linkedin'

let onTheHub: AddonView[] = [
    {
        slug: 'linkedin',
        connected: true,
        accounts: [{ id: LINKEDIN_ACCOUNT, name: 'Northwind', status: 'connected' }],
        coworkers: TEAM.slice(0, 2).map((member, index) => ({ ...member, accountId: LINKEDIN_ACCOUNT, events: index === 0 ? ['message', 'invitationAccepted'] : ['message'] })),
        team: TEAM,
        rules: { askBeforePosting: true },
        cost: { kind: 'monthly', slot: 'linkedin_slot', unit: 'account' },
    },
    { slug: 'whatsapp', connected: false, accounts: [], coworkers: [], team: TEAM, rules: {}, cost: { kind: 'monthly', slot: 'whatsapp_slot', unit: 'number' } },
    {
        slug: 'email',
        connected: true,
        base: DOMAIN,
        accounts: [{ id: DOMAIN, name: DOMAIN, status: 'connected' }],
        everyCoworker: true,
        coworkers: AGENTS.map(({ id, name, handle }) => ({ id, name, detail: `${handle}@${DOMAIN}`, events: ['mail'], mail: 'open' })),
        team: [],
        rules: { receivesMail: true },
        cost: { kind: 'included' },
    },
    { slug: 'slack', connected: false, accounts: [], coworkers: [], team: TEAM, rules: {}, cost: { kind: 'free' } },
    { slug: 'teams', connected: false, accounts: [], coworkers: [], team: TEAM, rules: {}, cost: { kind: 'free' } },
    { slug: 'telegram', connected: false, accounts: [], coworkers: [], team: TEAM, rules: {}, cost: { kind: 'free' } },
]

let onTheMachine: AddonView[] = [
    { slug: 'meetings', connected: true, base: 'Google Meet, Microsoft Teams, Zoom', accounts: [], everyCoworker: true, coworkers: TEAM.map((member, index) => ({ ...member, events: index < 3 ? ['meetingInvite'] : [] })), team: [], rules: {}, cost: { kind: 'included' } },
]

// Kept until the page is left, since the add-ons are read again after a change.
function withSave(addon: AddonView, save: AddonSave): AddonView {
    if (save.kind === 'calls') return addon.slug === 'meetings' ? withCoworker(addon, { id: save.coworkerId }, { events: save.on ? ['meetingInvite'] : [] }) : addon
    if (save.kind === 'mail') {
        if (addon.slug !== 'email') return addon
        const row = { id: save.coworkerId }
        return save.level === 'on' ? withCoworker(addon, row, { events: ['mail'] }) : withMailLevel(addon, row, save.level)
    }
    if (save.kind === 'mailLevels') return addon.slug === 'email' ? save.levels.reduce((next, { coworkerId, level }) => withMailLevel(next, { id: coworkerId }, level), addon) : addon
    if (save.kind === 'places') return isAppSlug(addon.slug) && isCoworkerAppSlug(addon.slug) ? withCoworker(addon, { id: save.coworkerId, accountId: save.accountId }, { places: save.places }) : addon
    if (addon.slug !== save.addon) return addon
    if (save.kind === 'askBeforePosting') return { ...addon, rules: { ...addon.rules, askBeforePosting: save.on } }
    if (save.kind === 'events') return withCoworker(addon, { id: save.coworkerId, accountId: save.accountId }, { events: save.events })
    const member = addon.team.find(({ id }) => id === save.coworkerId)
    return member ? withMember(addon, member, save.on, save.accountId) : addon
}

function withoutAccount(addon: AddonView, accountId: string): AddonView {
    const accounts = addon.accounts.filter(account => account.id !== accountId)
    if (accounts.length === addon.accounts.length) return addon
    return { ...addon, accounts, connected: accounts.length > 0, coworkers: addon.coworkers.filter(coworker => coworker.accountId !== accountId) }
}

export const ADDON_PARTS: { [K in 'addons' | 'machineAddons' | 'slackChannels' | 'teamsChannels' | 'teamsSetup' | 'whatsappRouting' | 'whatsappChats']: () => BootParts[K] } = {
    addons: () => ({ ok: true, value: onTheHub }),
    machineAddons: () => ({ ok: true, value: onTheMachine }),
    slackChannels: () => ({ ok: true, value: [] }),
    teamsChannels: () => ({ ok: true, value: [] }),
    teamsSetup: () => ({ ok: true, value: { status: 'new', organization: null, adminLink: '', signInUrl: '' } }),
    whatsappRouting: () => ({ ok: true, value: { connectionId: '', label: null, senders: [], unlisted: { kind: 'everyone' }, coworkers: [], access: {} } }),
    whatsappChats: () => ({ ok: true, value: [] }),
}

export const ADDON_ACTIONS: DemoBackend['actions'] = [
    answering(saveAddonAction, save => {
        onTheHub = onTheHub.map(addon => withSave(addon, save))
        onTheMachine = onTheMachine.map(addon => withSave(addon, save))
        return { ok: true as const, value: null }
    }),
    answering(saveWorkspaceInboundMailAction, receivesMail => {
        onTheHub = onTheHub.map(addon => (addon.slug === 'email' ? { ...addon, rules: { ...addon.rules, receivesMail } } : addon))
        return { ok: true as const }
    }),
    answering(disconnectAppConnectionAction, (_slug, connectionId) => {
        onTheHub = onTheHub.map(addon => withoutAccount(addon, connectionId))
        return { ok: true as const, value: null }
    }),
]
