import type { AddonEventKey, AddonsPart, AddonSummary } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useRef } from 'react'
import { useTranslations } from 'use-intl'

import { fetchAddOns, setAddOnEvents } from '@/api/addons'
import type { Caller } from '@/api/client'
import { useCaller } from '@/auth/useCaller'
import { isPaidAppSlug, paidAppScreen } from '@/components/paid-apps/paid-app-model'
import { putHub, useHub } from '@/data/hub-store'
import * as Haptics from '@/lib/haptics'
import { alertRefused } from '@/lib/refused-alert'

import { addOnLogoPath } from './AddOnLogo'
import { mergeAddOns, rowKeyOf, withEvent, type AddOnCoworker } from './add-ons'

const keyOf = (workspaceId: number, part: AddonsPart) => `add-ons:${workspaceId}:${part}`

// One change at a time: each sends every event of a coworker, so a late answer must not undo the next.
let saving: Promise<unknown> = Promise.resolve()
let waiting = 0

// The add-ons of the workspace, read again each time a screen that shows them comes back on top.
// `unknown`: the hub could not say, one older than this page included.
export function useAddOns() {
    const t = useTranslations('mobileSettings.addOns')
    const caller = useCaller()
    const hub = useHub(caller && keyOf(caller.workspaceId, 'hub'), () => fetchAddOns(caller!, 'hub'))
    const readsMachine = !!hub.value?.some(addOn => addOn.machine === 'loading')
    const machine = useHub(caller && readsMachine ? keyOf(caller.workspaceId, 'machine') : null, () => fetchAddOns(caller!, 'machine'))

    const { reload: reloadHub } = hub
    const { reload: reloadMachine } = machine
    const opened = useRef(false)
    useFocusEffect(
        useCallback(() => {
            if (opened.current) {
                void reloadHub()
                void reloadMachine()
            }
            opened.current = true
        }, [reloadHub, reloadMachine])
    )

    const addOns = useMemo(() => (hub.value ? mergeAddOns(hub.value, machine.value, machine.failed) : null), [hub.value, machine.value, machine.failed])

    // Shown at once, then read again once the last save has answered: a refused change is taken back, and
    // what the hub settled along with one shows.
    const change = (next: AddonSummary, save: (caller: Caller) => Promise<void>) => {
        if (!caller) return
        const part: AddonsPart = machine.value?.some(addOn => addOn.slug === next.slug) ? 'machine' : 'hub'
        const held = part === 'machine' ? machine : hub
        putHub(keyOf(caller.workspaceId, part), (held.value ?? []).map(addOn => (addOn.slug === next.slug ? next : addOn)))
        void Haptics.selectionAsync()
        waiting += 1
        saving = saving
            .then(() => save(caller))
            .catch((err: unknown) => alertRefused(t('saveFailed'), err))
            .then(() => {
                waiting -= 1
                if (waiting === 0) void held.reload()
            })
    }

    return { addOns, unknown: hub.failed && !hub.value, change, reload: reloadHub }
}

export type AddOnChange = ReturnType<typeof useAddOns>['change']

// One event of a coworker, sent with the ones it keeps.
export function setWake(change: AddOnChange, addOn: AddonSummary, coworker: AddOnCoworker, event: AddonEventKey, on: boolean) {
    const next = withEvent(addOn, coworker, event, on)
    const events = next.coworkers.find(row => rowKeyOf(row) === rowKeyOf(coworker))?.events ?? []
    change(next, caller => setAddOnEvents(caller, addOn.slug, coworker.id, { accountId: coworker.accountId, events }))
}

// Where the account of an add-on is connected, signed in again or removed.
export function openAddOnAccount({ slug, accounts }: AddonSummary) {
    if (isPaidAppSlug(slug)) return router.push(paidAppScreen(slug, { agentId: null, icon: addOnLogoPath(slug) }))
    if (accounts.length > 0) return router.push({ pathname: '/connectors/entry', params: { id: accounts[0].id } })
    router.push({ pathname: '/connectors/connect', params: { slug } })
}
