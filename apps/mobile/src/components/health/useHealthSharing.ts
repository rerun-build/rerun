import { HEALTH_DAYS_KEPT, HEALTH_KINDS, type HealthAccess, type HealthDataView, type HealthDay, type HealthKind } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, AppState } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import { fetchHealthData, shareHealthData, stopSharingHealthData } from '@/api/health'
import { useAuth } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { putHub, useHub } from '@/data/hub-store'
import { lastDays } from '@/health/days'
import { followSharedHealth } from '@/health/keep-synced'
import { healthReader } from '@/health/reader'
import type { HealthGrants, HealthReader } from '@/health/reader-types'
import { forgetSharedHere, healthDeviceId, keepSharedHere } from '@/health/shared-here'
import { healthKey, healthSyncSettled, syncHealth } from '@/health/sync'

import { holdsNothing, latestOf, syncedAgoOf, type HealthPhase, type HealthSharing } from './health-model'

const NO_ACCESS: HealthAccess = { everyone: false, agentIds: [] }
const NOT_OFFERED: HealthDataView = { available: false, sharing: null }

let device: string | null = null

function useDeviceId(): string | null {
    const [deviceId, setDeviceId] = useState(device)
    useEffect(() => {
        if (deviceId || !healthReader) return
        healthDeviceId().then(
            found => {
                device = found
                setDeviceId(found)
            },
            error => console.warn('[health] this phone has no name yet', error)
        )
    }, [deviceId])
    return deviceId
}

// What this phone shares in the open workspace. `offered` is false where the build, the phone or the
// workspace's machine cannot.
export function useSharedHealth() {
    const caller = useCaller()
    const deviceId = useDeviceId()
    const { value: view } = useHub(caller && healthReader ? healthKey(caller.workspaceId) : null, async () => ((await healthReader!.status()) === 'none' ? NOT_OFFERED : fetchHealthData(caller!)))
    const shared = view?.sharing && view.sharing.deviceId === deviceId ? view.sharing : null
    return { caller, deviceId, offered: view?.available === true, shared, sharedAnywhere: view?.sharing ?? null }
}

type OnPhone = { grants: HealthGrants; days: HealthDay[] }

async function readPhone(reader: HealthReader, kinds: readonly HealthKind[]): Promise<OnPhone> {
    const [grants, days] = await Promise.all([reader.grants(), reader.readDays(kinds, lastDays(HEALTH_DAYS_KEPT))])
    return { grants, days }
}

function noticeOf(phone: OnPhone | null): HealthSharing['notice'] {
    if (!phone) return null
    if (phone.grants.allowed === null) return holdsNothing(phone.days) ? 'noData' : null
    if (phone.grants.background === 'allowed') return null
    return phone.grants.background === 'refused' ? 'background' : 'backgroundUnavailable'
}

// The Health sheet of the Vault and the card of a chat: what is picked, the phone's own permission, then
// the first days sent. `asked`: the kinds a card asks for, picked on top of what is shared already.
export function useHealthSharing(asked?: readonly HealthKind[]) {
    const t = useTranslations('mobileConnectors.health')
    const tCommon = useTranslations('mobileCommon')
    const tSettings = useTranslations('mobileSettings.notifications')
    const { session } = useAuth()
    const userId = session?.user.id ?? null
    const { caller, deviceId, offered, shared, sharedAnywhere } = useSharedHealth()
    const [picked, setPicked] = useState<readonly HealthKind[] | null>(null)
    const [step, setStep] = useState<Exclude<HealthPhase, 'on'>>('off')
    const [phone, setPhone] = useState<OnPhone | null>(null)
    const [movedAccess, setMovedAccess] = useState<HealthAccess | null>(null)
    // Turned on from another phone, the coworkers picked on the one before still read it.
    const access = movedAccess ?? sharedAnywhere?.access ?? NO_ACCESS
    const sharedKinds = shared?.kinds.join(' ') ?? null
    const syncedAt = shared?.syncedAt ?? null

    const lookAgain = useCallback(async () => {
        if (!healthReader) return
        if (sharedKinds) setPhone(await readPhone(healthReader, HEALTH_KINDS.filter(kind => sharedKinds.split(' ').includes(kind))))
        else if ((await healthReader.status()) === 'ready') {
            const { allowed } = await healthReader.grants()
            setStep(current => (current === 'missing' || (current === 'refused' && allowed?.length) ? 'off' : current))
        }
    }, [sharedKinds])

    // Back from Health Connect or from the store, what they changed there shows at once.
    useEffect(() => {
        const look = () => void lookAgain().catch(error => console.warn('[health] the phone was not read', error))
        look()
        const subscription = AppState.addEventListener('change', state => state === 'active' && look())
        return () => subscription.remove()
    }, [lookAgain, syncedAt])

    // The hub words its own refusals; what the phone or the network threw is no text for a person.
    // A change or a stop that fails leaves the data shared: only a first sharing may say it was not.
    const failed = (error: unknown) => {
        console.warn('[health] not done', error)
        Alert.alert(sharedAnywhere ? tSettings('saveFailed') : t('failed'), error instanceof ApiError ? error.message : tCommon('errors.tryAgainShortly'))
    }

    const endSharing = async (from: Caller, person: string) => {
        const view = await stopSharingHealthData(from)
        await forgetSharedHere(person, from.workspaceId)
        await followSharedHealth(person)
        putHub(healthKey(from.workspaceId), view)
    }

    // Resolves to the kinds that can be read, once the first days are with the workspace; null when nothing is shared.
    const share = async (kinds: readonly HealthKind[], next: HealthAccess): Promise<HealthKind[] | null> => {
        if (!healthReader || !caller || !userId || !deviceId) return null
        setStep('asking')
        try {
            if ((await healthReader.status()) !== 'ready') {
                setStep('missing')
                return null
            }
            const { allowed } = await healthReader.ask(kinds)
            const readable = kinds.filter(kind => allowed?.includes(kind) ?? true)
            if (readable.length === 0) {
                setStep(shared ? 'off' : 'refused')
                if (!shared) return null
            }
            await healthSyncSettled(caller.workspaceId)
            const view = await shareHealthData(caller, { source: healthReader.source, deviceId, kinds: [...kinds], access: next })
            await keepSharedHere(userId, caller.workspaceId, kinds)
            await followSharedHealth(userId)
            putHub(healthKey(caller.workspaceId), view)
            try {
                await syncHealth(caller, userId)
            } catch (error) {
                // No day reached the workspace: a sharing that starts here ends with it, as the message says.
                if (!sharedAnywhere) await endSharing(caller, userId).catch(left => console.warn('[health] the sharing was left on', left))
                throw error
            }
            setPicked(null)
            setStep('off')
            return readable
        } catch (error) {
            setStep('off')
            failed(error)
            return null
        }
    }

    const stop = async () => {
        if (!caller || !userId) return
        try {
            await endSharing(caller, userId)
            setPicked(null)
            setPhone(null)
        } catch (error) {
            failed(error)
        }
    }

    const changeAccess = async (next: HealthAccess) => {
        if (!caller || !shared) return
        setMovedAccess(next)
        try {
            putHub(healthKey(caller.workspaceId), await shareHealthData(caller, { source: shared.source, deviceId: shared.deviceId, kinds: shared.kinds, access: next }))
        } catch (error) {
            failed(error)
        } finally {
            setMovedAccess(null)
        }
    }

    const kinds = useMemo(() => {
        if (picked) return picked
        if (!shared) return asked ?? HEALTH_KINDS
        return HEALTH_KINDS.filter(kind => shared.kinds.includes(kind) || asked?.includes(kind))
    }, [picked, shared, asked])
    const pick = (kind: HealthKind, on: boolean) => {
        const next = HEALTH_KINDS.filter(candidate => (candidate === kind ? on : kinds.includes(candidate)))
        setPicked(next)
        return next
    }

    const allowed = phone?.grants.allowed
    const sharing = useMemo<HealthSharing>(() => ({ phase: step, kinds, notAllowed: allowed && shared ? shared.kinds.filter(kind => !allowed.includes(kind)) : [], latest: phone ? latestOf(phone.days) : {}, syncedAgo: syncedAgoOf(syncedAt), notice: noticeOf(phone) }), [step, kinds, shared, allowed, phone, syncedAt])

    return { offered, shared, access, sharing, pick, share, stop, changeAccess }
}
