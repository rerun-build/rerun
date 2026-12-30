import { HEALTH_SOURCE_NAMES, type HealthDay, type HealthKind, type HealthSource } from '@rerun/contracts'
import { Platform } from 'react-native'

import type { Connector } from '@/components/connectors/connectors-model'
import type { IconName } from '@/components/ui/Icon'
import { MINUTE_MS } from '@/health/days'

export const HEALTH_ICONS: Record<HealthKind, IconName> = { steps: 'footprints', sleep: 'moon', heart: 'heart-pulse', workouts: 'dumbbell' }

// `missing`: Android 13 and older have it as an app to install. `refused`: no kind was allowed.
export type HealthPhase = 'off' | 'asking' | 'on' | 'missing' | 'refused'

export type SyncedAgo = { unit: 'now' | 'minutes' | 'hours' | 'days'; count: number }

export type HealthLatest = { steps?: number; sleepMinutes?: number; restingBeats?: number; workouts?: number }

export type HealthSharing = {
    phase: HealthPhase
    kinds: readonly HealthKind[]
    // Asked for, but turned off in Health Connect itself.
    notAllowed: readonly HealthKind[]
    latest: HealthLatest
    syncedAgo: SyncedAgo | null
    // `background`: Android was not allowed to read while the app is closed; `backgroundUnavailable`: it
    // cannot on this phone. `noData`: an iPhone holds nothing, or was not allowed and does not say so.
    notice: 'background' | 'backgroundUnavailable' | 'noData' | null
}

export const healthConnector = (source: HealthSource): Connector => ({ slug: source, name: HEALTH_SOURCE_NAMES[source], category: 'other', summary: '', can: '', icon: `/services/${source}.png`, featuredRank: -1, requiresSecrets: false, authMethods: null, installStatus: null, usagePrice: null })

// The one of this phone, named even where the build was made without it.
export const HEALTH_SOURCE: HealthSource = Platform.OS === 'android' ? 'health-connect' : 'apple-health'
export const HEALTH_CONNECTOR = healthConnector(HEALTH_SOURCE)

export function syncedAgoOf(syncedAt: string | null, now = Date.now()): SyncedAgo | null {
    if (!syncedAt) return null
    const minutes = Math.floor((now - Date.parse(syncedAt)) / MINUTE_MS)
    if (minutes < 1) return { unit: 'now', count: 0 }
    if (minutes < 60) return { unit: 'minutes', count: minutes }
    if (minutes < 60 * 24) return { unit: 'hours', count: Math.floor(minutes / 60) }
    return { unit: 'days', count: Math.floor(minutes / (60 * 24)) }
}

// Yesterday's steps, last night, the last resting beats, the workouts of a week: `days` ends on today.
export function latestOf(days: readonly HealthDay[]): HealthLatest {
    return {
        steps: days.at(-2)?.steps ?? undefined,
        sleepMinutes: days.at(-1)?.sleep?.minutes,
        restingBeats: days.findLast(day => day.heart?.resting)?.heart?.resting ?? undefined,
        workouts: days.slice(-7).reduce((count, day) => count + day.workouts.length, 0),
    }
}

export const holdsNothing = (days: readonly HealthDay[]) => days.every(day => day.steps === null && !day.sleep && !day.heart && day.workouts.length === 0)
