import { mobileApi, type AddonsPart, type AddonSlug, type AddonSummary, type SetAddonCoworkerInput, type SetAddonEventsInput, type SetAddonMailLevelsInput } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchAddOns(caller: Caller, part: AddonsPart): Promise<AddonSummary[]> {
    return (await hub(mobileApi.getAddons, { ...caller, query: { part } })).addons
}

export async function setAddOnCoworker(caller: Caller, addon: AddonSlug, coworkerId: string, lent: SetAddonCoworkerInput): Promise<void> {
    await hub(mobileApi.setAddonCoworker, { ...caller, params: { addon, id: coworkerId }, body: lent })
}

export async function setAddOnEvents(caller: Caller, addon: AddonSlug, coworkerId: string, wakes: SetAddonEventsInput): Promise<void> {
    await hub(mobileApi.setAddonEvents, { ...caller, params: { addon, id: coworkerId }, body: wakes })
}

export async function setAddOnMailLevels(caller: Caller, levels: SetAddonMailLevelsInput['levels']): Promise<void> {
    await hub(mobileApi.setAddonMailLevels, { ...caller, body: { levels } })
}
