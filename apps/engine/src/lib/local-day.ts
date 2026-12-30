// `2026-12-29 08:12` on the clock of a time zone. The day alone is `localIsoDate` of the contracts.
export function localMinute(at: Date, timezone: string): string {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(part => [part.type, part.value]))
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

// A calendar day moved by whole days, whatever the zone: no clock change is in the way.
export function shiftDay(day: string, by: number): string {
    const at = new Date(`${day}T00:00:00Z`)
    at.setUTCDate(at.getUTCDate() + by)
    return at.toISOString().slice(0, 10)
}
