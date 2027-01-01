import type { AiDataSettings, AiRegion } from '@rerun/contracts'

import type { NewClient } from '@/ee/lib/organizations/new-client'
import { MAX_CLIENT_INVITES } from '@/ee/lib/organizations/new-client'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

import { isEmail } from '../input'

export type InviteRole = NewClient['invites'][number]['role']
export type InviteRow = { id: number; email: string; role: InviteRole }

// `file` null: the one already hosted for the client that waits for its card.
export type ClientLogo = { url: string; file: File | null }

// `aiProfileId` null: nobody picked one, the client follows the default of the organization.
export type ClientDraft = { name: string; logo: ClientLogo | null; invites: InviteRow[]; region: string | null; aiRegion: AiRegion; aiProfileId: string | null; credits: number }

const typedEmail = ({ email }: InviteRow) => email.trim().toLowerCase()

type InviteProblem = 'invalid' | 'twice'

// By row. An empty row invites nobody, and is no mistake.
export function inviteProblems(rows: readonly InviteRow[]): Map<number, InviteProblem> {
    const problems = new Map<number, InviteProblem>()
    const seen = new Set<string>()
    for (const row of rows) {
        const email = typedEmail(row)
        if (!email) continue
        if (!isEmail(email)) problems.set(row.id, 'invalid')
        else if (seen.has(email)) problems.set(row.id, 'twice')
        seen.add(email)
    }
    return problems
}

const nextId = (rows: readonly InviteRow[]) => Math.max(0, ...rows.map(row => row.id)) + 1

// The first person invited runs the workspace, the next ones work in it.
export const FIRST_INVITE: InviteRow = { id: 1, email: '', role: 'admin' }

export const canInviteMore = (rows: readonly InviteRow[]): boolean => rows.length < MAX_CLIENT_INVITES

export const withInvite = (rows: readonly InviteRow[]): InviteRow[] => (canInviteMore(rows) ? [...rows, { id: nextId(rows), email: '', role: 'member' }] : [...rows])

export const withoutInvite = (rows: readonly InviteRow[], id: number): InviteRow[] => {
    const left = rows.filter(row => row.id !== id)
    return left.length ? left : [{ ...FIRST_INVITE, id: nextId(rows) }]
}

export const isClientReady = (draft: ClientDraft): boolean => !!draft.name.trim() && inviteProblems(draft.invites).size === 0

export const invitedBy = (draft: ClientDraft): NewClient['invites'] => draft.invites.filter(typedEmail).map(row => ({ email: typedEmail(row), role: row.role }))

// Only a route other than the organization's is sent: otherwise the client follows its default.
export function clientOf(draft: ClientDraft, aiData: AiDataSettings): Omit<NewClient, 'iconUrl' | 'locale'> {
    return { name: draft.name.trim(), invites: invitedBy(draft), region: draft.region, aiData: draft.aiRegion === aiData.region ? null : { ...aiData, region: draft.aiRegion }, aiProfileId: draft.aiProfileId }
}

export function clientForm(draft: ClientDraft, aiData: AiDataSettings): FormData {
    const form = new FormData()
    form.append('client', JSON.stringify(clientOf(draft, aiData)))
    if (draft.logo?.file) form.append('logoFile', draft.logo.file)
    else if (draft.logo) form.append('keepLogo', 'true')
    return form
}

// The same for the same client: its checkout is opened once, however often its dialog is.
export function clientKey(draft: ClientDraft, aiData: AiDataSettings): string {
    const file = draft.logo?.file
    return JSON.stringify([clientOf(draft, aiData), file ? [file.name, file.size, file.lastModified] : (draft.logo?.url ?? null)])
}

export function logoProblem(file: { type: string; size: number }): 'type' | 'tooLarge' | null {
    if (!LOGO_ACCEPT.split(',').includes(file.type)) return 'type'
    return file.size > LOGO_MAX_BYTES ? 'tooLarge' : null
}

const STARTING_CREDITS = [250, 500, 1000]

// What a client may start with: nothing, or an amount the reserve covers.
export const creditChoices = (reserve: number): number[] => [0, ...STARTING_CREDITS.filter(amount => amount <= reserve)]
