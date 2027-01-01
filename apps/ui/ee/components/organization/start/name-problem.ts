import { isOrganizationName, ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'

export type NameProblem = { kind: 'missing' } | { kind: 'tooLong'; length: number } | { kind: 'characters'; characters: string } | { kind: 'invalid' }

// What is wrong with the name, precisely enough to fix it. `invalid`: a character that does not show.
export function nameProblem(raw: string): NameProblem | null {
    const name = raw.trim()
    if (!name) return { kind: 'missing' }
    if (isOrganizationName(name)) return null
    const characters = [...new Set(name)].filter(character => character.trim() && !isOrganizationName(character))
    if (characters.length > 0) return { kind: 'characters', characters: characters.join(' ') }
    return name.length > ORGANIZATION_NAME_MAX ? { kind: 'tooLong', length: name.length } : { kind: 'invalid' }
}
