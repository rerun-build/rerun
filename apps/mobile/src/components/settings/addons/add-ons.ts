import type { AddonEventKey, AddonSummary, CoworkerMailLevel } from '@rerun/contracts'

export type AddOnCoworker = AddonSummary['coworkers'][number]
export type AddOnMember = AddonSummary['team'][number]

const sameRow = (a: Pick<AddOnCoworker, 'id' | 'accountId'>, b: Pick<AddOnCoworker, 'id' | 'accountId'>) => a.id === b.id && a.accountId === b.accountId

export const rowKeyOf = ({ id, accountId }: Pick<AddOnCoworker, 'id' | 'accountId'>) => `${accountId ?? ''}:${id}`

// The machine's add-ons take the place the first read kept for them. One it does not know leaves the
// list; one it did not answer for stays, greyed: said "off" it would read as a setting.
export function mergeAddOns(hub: readonly AddonSummary[], machine: readonly AddonSummary[] | null, machineFailed: boolean): AddonSummary[] {
    return hub.flatMap(addOn => {
        if (addOn.machine !== 'loading') return [addOn]
        if (machine) return machine.filter(read => read.slug === addOn.slug)
        return [machineFailed ? { ...addOn, machine: 'off' as const } : addOn]
    })
}

export function withEvent(addOn: AddonSummary, coworker: AddOnCoworker, event: AddonEventKey, on: boolean): AddonSummary {
    const others = coworker.events.filter(key => key !== event)
    return { ...addOn, coworkers: addOn.coworkers.map(row => (sameRow(row, coworker) ? { ...row, events: on ? [...others, event] : others } : row)) }
}

// A level wakes the coworker or not: both move together.
export function withMailLevel(addOn: AddonSummary, ids: readonly string[], level: CoworkerMailLevel): AddonSummary {
    const events: AddonEventKey[] = level === 'off' ? [] : ['mail']
    return { ...addOn, coworkers: addOn.coworkers.map(row => (ids.includes(row.id) ? { ...row, events, mailLevel: level } : row)) }
}

// The level these coworkers are all on, null when they differ.
export function sharedMailLevel(coworkers: readonly AddOnCoworker[]): CoworkerMailLevel | null {
    const [first, ...others] = coworkers
    return first?.mailLevel && others.every(row => row.mailLevel === first.mailLevel) ? first.mailLevel : null
}

// A coworker who joins wakes on nothing yet: each event is switched on for it.
export function withMember(addOn: AddonSummary, member: AddOnMember, accountId: string, on: boolean): AddonSummary {
    const row: AddOnCoworker = { ...member, accountId, detail: null, events: [], unreached: false }
    const others = addOn.coworkers.filter(coworker => !sameRow(coworker, row))
    return { ...addOn, coworkers: on ? [...others, row] : others }
}

export const signedOutCount = (addOn: AddonSummary): number => addOn.accounts.filter(account => account.status === 'signedOut').length
