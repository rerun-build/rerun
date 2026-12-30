import { HEALTH_KINDS, type HealthKind, type HealthSource } from './health-data.js'
import { coerceJsonArray } from './json-input.js'

// The coworker asking the person to share their phone's health data with it. `kinds`: what it needs,
// already picked on the card; the person chooses.
export type HealthDataRequest = { reason: string; kinds: HealthKind[] }

export type HealthDataShared = { source: HealthSource; kinds: HealthKind[] }

const kindsIn = (values: unknown): HealthKind[] => HEALTH_KINDS.filter(kind => Array.isArray(values) && values.includes(kind))

export function pendingHealthRequest(input: Record<string, unknown>): HealthDataRequest {
    const kinds = kindsIn(coerceJsonArray(input.kinds))
    return { reason: typeof input.reason === 'string' ? input.reason.trim() : '', kinds: kinds.length > 0 ? kinds : [...HEALTH_KINDS] }
}

export const HEALTH_SOURCE_NAMES: Record<HealthSource, string> = { 'health-connect': 'Health Connect', 'apple-health': 'Apple Health' }

const HEALTH_SHARED_NEXT = 'Read it with read_health, then go on with what I asked.'

export function serializeHealthShared({ source, kinds }: HealthDataShared): string {
    return `Health data: **SHARED** — ${HEALTH_SOURCE_NAMES[source]}: ${kinds.join(', ')}\n\n${HEALTH_SHARED_NEXT}`
}

const HEALTH_SHARED_RESULT = /^Health data: \*\*SHARED\*\* — (Health Connect|Apple Health): ([a-z, ]+)\n\nRead it with read_health/

export function parseHealthShared(text: string): HealthDataShared | null {
    const match = HEALTH_SHARED_RESULT.exec(text.trim())
    if (!match) return null
    const [, name, kinds] = match
    return { source: name === HEALTH_SOURCE_NAMES['apple-health'] ? 'apple-health' : 'health-connect', kinds: kindsIn(kinds!.split(', ')) }
}
