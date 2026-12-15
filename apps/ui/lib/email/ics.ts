// What a coworker needs to know of a calendar invitation sent to its address: when, who, where to
// join. Only the first event of the file is read; an invitation carries one.

type InvitationPerson = { name: string | null; email: string; status: string | null }

export type Invitation = {
    method: string | null
    uid: string | null
    title: string | null
    // ISO 8601: `2026-12-16T14:00:00Z` in UTC, `2026-12-16T14:00:00` in `timeZone`, `2026-12-16` all day.
    start: string | null
    end: string | null
    timeZone: string | null
    allDay: boolean
    organizer: InvitationPerson | null
    attendees: InvitationPerson[]
    location: string | null
    videoLink: string | null
    description: string | null
}

type Property = { name: string; params: Record<string, string>; value: string }

const MAX_DESCRIPTION = 2000
const MAX_ATTENDEES = 50
const VIDEO_HOSTS = /^(?:[a-z0-9-]+\.)*(?:meet\.google\.com|zoom\.us|zoomgov\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|meet\.jit\.si|around\.co)$/i
const URL_PATTERN = /https:\/\/[^\s<>"'\\]+/gi

function unfold(text: string): string[] {
    return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

function unescapeText(value: string): string {
    return value.replace(/\\([nN,;\\])/g, (_, char: string) => (char === 'n' || char === 'N' ? '\n' : char))
}

function parseLine(line: string): Property | null {
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
        const char = line[i]
        if (char === '"') inQuotes = !inQuotes
        else if (char === ':' && !inQuotes) {
            const [name, ...rawParams] = line.slice(0, i).split(';')
            const params: Record<string, string> = {}
            for (const raw of rawParams) {
                const at = raw.indexOf('=')
                if (at > 0) params[raw.slice(0, at).toUpperCase()] = raw.slice(at + 1).replace(/^"|"$/g, '')
            }
            return { name: name.toUpperCase(), params, value: line.slice(i + 1) }
        }
    }
    return null
}

function dateOf(property: Property | undefined): { iso: string | null; timeZone: string | null; allDay: boolean } {
    const match = property?.value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/)
    if (!property || !match) return { iso: null, timeZone: null, allDay: false }
    const [, year, month, day, hour, minute, second, utc] = match
    if (!hour) return { iso: `${year}-${month}-${day}`, timeZone: null, allDay: true }
    return { iso: `${year}-${month}-${day}T${hour}:${minute}:${second}${utc}`, timeZone: utc ? 'UTC' : (property.params.TZID ?? null), allDay: false }
}

function personOf(property: Property): InvitationPerson | null {
    const email = property.value.replace(/^mailto:/i, '').trim().toLowerCase()
    if (!email.includes('@')) return null
    return { name: property.params.CN?.trim() || null, email, status: property.params.PARTSTAT?.toLowerCase() ?? null }
}

function videoLinkIn(texts: readonly (string | undefined)[]): string | null {
    for (const text of texts) {
        for (const candidate of text?.match(URL_PATTERN) ?? []) {
            try {
                const url = new URL(candidate.replace(/[),.;]+$/, ''))
                if (VIDEO_HOSTS.test(url.hostname)) return url.toString()
            } catch {
                continue
            }
        }
    }
    return null
}

export function isCalendarFile(name: string | null | undefined, contentType: string | null | undefined): boolean {
    return /^text\/calendar\b/i.test(contentType ?? '') || /\.ics$/i.test(name ?? '')
}

// Null for a file that holds no event.
export function readInvitation(ics: string): Invitation | null {
    let method: string | null = null
    let inEvent = false
    let depth = 0
    const event: Property[] = []
    for (const line of unfold(ics)) {
        const property = parseLine(line)
        if (!property) continue
        if (property.name === 'BEGIN') {
            if (property.value.toUpperCase() === 'VEVENT' && event.length === 0) inEvent = true
            else if (inEvent) depth++
            continue
        }
        if (property.name === 'END') {
            if (inEvent && depth > 0) depth--
            else if (inEvent && property.value.toUpperCase() === 'VEVENT') break
            continue
        }
        if (inEvent && depth === 0) event.push(property)
        else if (!inEvent && property.name === 'METHOD') method = property.value.trim().toUpperCase()
    }
    if (event.length === 0) return null

    const first = (name: string) => event.find(property => property.name === name)
    const text = (name: string) => {
        const value = first(name)?.value
        return value === undefined ? null : unescapeText(value).trim() || null
    }
    const start = dateOf(first('DTSTART'))
    const end = dateOf(first('DTEND'))
    const organizerProperty = first('ORGANIZER')
    const description = text('DESCRIPTION')
    const location = text('LOCATION')
    return {
        method,
        uid: text('UID'),
        title: text('SUMMARY'),
        start: start.iso,
        end: end.iso,
        timeZone: start.timeZone,
        allDay: start.allDay,
        organizer: organizerProperty ? personOf(organizerProperty) : null,
        attendees: event
            .filter(property => property.name === 'ATTENDEE')
            .flatMap(property => personOf(property) ?? [])
            .slice(0, MAX_ATTENDEES),
        location,
        videoLink: videoLinkIn([text('X-GOOGLE-CONFERENCE') ?? undefined, text('X-MICROSOFT-SKYPETEAMSMEETINGURL') ?? undefined, text('URL') ?? undefined, location ?? undefined, description ?? undefined]),
        description: description && description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description,
    }
}
