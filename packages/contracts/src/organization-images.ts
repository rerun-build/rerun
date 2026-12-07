import { z } from 'zod'

import { coworkerImageSchema } from './coworker-look.js'

// An image an organization offers its clients' coworkers. Its name only helps the agency and its
// clients pick it.
export const organizationCoworkerImageSchema = coworkerImageSchema.extend({ name: z.string().trim().max(40) })
export type OrganizationCoworkerImage = z.infer<typeof organizationCoworkerImageSchema>

export const COWORKER_IMAGE_LIMIT = 60

// The library every organization starts with: grain gradients, no figure, ten colours each seen twice,
// against its own colour then between its neighbours. The app serves them from apps/ui/public, and the
// migration that adds the library writes the same list: change both together.
const BASE_COLORS = ['indigo', 'blue', 'purple', 'pink', 'magenta', 'green', 'emerald', 'orange', 'sky', 'teal'] as const

const titleOf = (color: string) => color[0].toUpperCase() + color.slice(1)

export const BASE_COWORKER_IMAGES: OrganizationCoworkerImage[] = BASE_COLORS.flatMap(color => [
    { id: `base-contrast-${color}`, name: titleOf(color), url: `/coworker-images/contrast/${color}.webp` },
    { id: `base-analog-${color}`, name: `${titleOf(color)} mist`, url: `/coworker-images/analog/${color}.webp` },
])

// The library as stored, without what no longer parses: one broken entry does not take the others down.
export function parseCoworkerImageLibrary(value: unknown): OrganizationCoworkerImage[] {
    if (!Array.isArray(value)) return []
    return value.flatMap(entry => {
        const parsed = organizationCoworkerImageSchema.safeParse(entry)
        return parsed.success ? [parsed.data] : []
    })
}

// What a coworker without a picture shows: the first letter of its first and last words (« Chief of
// Staff » is CS, not CO), or the first one alone where two would not fit. A word that opens on an
// emoji or a sign does not count: the portrait of a push or an email draws letters and digits only.
export function portraitInitials(name: string, letters: 1 | 2 = 2): string {
    const firsts = name
        .split(/[\s@._-]+/)
        .filter(part => /^[\p{L}\p{N}]/u.test(part))
        .map(part => Array.from(part)[0].toUpperCase())
    const shown = letters === 1 || firsts.length < 2 ? firsts.slice(0, 1) : [firsts[0], firsts[firsts.length - 1]]
    return shown.join('') || '?'
}
