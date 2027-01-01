import type { ExpertListing } from '@/ee/lib/organizations/expert-profile'

// What an agency set up already, for the steps of Getting started. `domain` null: this install gives its
// organizations no address of their own, so there is no such step.
export type OrganizationSetup = {
    brand: boolean
    domain: 'none' | 'waiting' | 'live' | 'skipped' | null
    // `waiting`: filled in, and its workspace not made yet.
    client: { state: 'none' } | { state: 'waiting'; name: string } | { state: 'live'; name: string; workspaceId: number }
    expert: { listing: ExpertListing; started: boolean; coverUrl: string }
}

export type SetupStepId = 'brand' | 'domain' | 'client' | 'expert'
// `resume`: left halfway by the agency. `waiting`: in somebody else's hands. A `skipped` step counts as done.
type SetupStepState = 'todo' | 'resume' | 'waiting' | 'skipped' | 'done'
export type SetupStep = { id: SetupStepId; state: SetupStepState }

const DOMAIN_STATE = { none: 'todo', waiting: 'waiting', live: 'done', skipped: 'skipped' } as const satisfies Record<NonNullable<OrganizationSetup['domain']>, SetupStepState>
const CLIENT_STATE = { none: 'todo', waiting: 'resume', live: 'done' } as const satisfies Record<OrganizationSetup['client']['state'], SetupStepState>

export function setupStepsOf({ brand, domain, client, expert }: OrganizationSetup): SetupStep[] {
    return [
        { id: 'brand', state: brand ? 'done' : 'todo' },
        ...(domain ? [{ id: 'domain', state: DOMAIN_STATE[domain] } as const] : []),
        { id: 'client', state: CLIENT_STATE[client.state] },
        { id: 'expert', state: expert.listing === 'incomplete' || expert.listing === 'ready' ? 'todo' : 'done' },
    ]
}

export const isStepOver = ({ state }: SetupStep): boolean => state === 'done' || state === 'skipped'

export const stepsOver = (steps: readonly SetupStep[]): number => steps.filter(isStepOver).length

// The one to do now: what was left halfway first, else the first nobody started.
export function currentStepOf(steps: readonly SetupStep[]): SetupStepId | null {
    return (steps.find(step => step.state === 'resume') ?? steps.find(step => step.state === 'todo'))?.id ?? null
}

// The prompt given to an AI app sets the brand and the domain: it is offered while one of them is left.
export const promptHelps = (steps: readonly SetupStep[]): boolean => steps.some(step => (step.id === 'brand' || step.id === 'domain') && step.state === 'todo')
