import { clipOnWord, engineSlug } from '@rerun/contracts'
import { skillCatalog } from './brain.js'
import type { SkillSummary } from './loader.js'

const MORE_IN_BRAIN = 'The company Brain holds skills you do not use yet: when none of yours fits a task, look with skill_brain_list and join one with skill_brain_join before writing your own.'

const DETAILED_CHARS = 4_000
const COMPACT_CHARS = 2_000

function singleLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim()
}

export function skillPreview(text: string, max: number): string {
    return clipOnWord(singleLine(text), max)
}

// The first lines describe when to use a skill. Keep as many other skills discoverable by
// name as will fit. A display name is especially useful when its slug is transliterated.
export function skillIndexLines<T extends SkillSummary>(skills: T[], line: (skill: T, name: string, description: string) => string, searchHint = ''): string {
    const detailed: string[] = []
    const compact: string[] = []
    let shortened = false
    let remaining = DETAILED_CHARS
    let nameRoom = COMPACT_CHARS
    for (const skill of skills) {
        const fullName = singleLine(skill.name) || skill.slug
        const name = clipOnWord(fullName, 80)
        if (compact.length === 0) {
            const fullDescription = singleLine(skill.description)
            const description = clipOnWord(fullDescription, 160)
            if (name !== fullName || description !== fullDescription) shortened = true
            const text = line(skill, name, description)
            if (text.length + 1 <= remaining) {
                detailed.push(text)
                remaining -= text.length + 1
                continue
            }
        }
        const label = engineSlug(name) === skill.slug ? skill.slug : `${name} (${skill.slug})`
        if (label.length + 2 > nameRoom) break
        compact.push(label)
        nameRoom -= label.length + 2
    }
    const omitted = skills.length - detailed.length - compact.length
    if (compact.length) detailed.push(`Other skills (names only): ${compact.join(', ')}`)
    if (omitted) detailed.push(`Additional skills not listed: ${omitted}.`)
    if (searchHint && (shortened || compact.length || omitted)) detailed.push(searchHint)
    return detailed.join('\n')
}

export async function buildSkillIndex(agentId: string): Promise<string> {
    const { usable: skills, joinable } = await skillCatalog(agentId)
    const more = joinable.length ? MORE_IN_BRAIN : ''
    if (skills.length === 0) return more
    const body = skillIndexLines(
        skills,
        (skill, name, description) => {
            const origin = skill.fromBrain ? (skill.editor ? ' [shared from the Brain, you can edit it]' : ' [shared from the Brain]') : ''
            return `- ${name} (slug: ${skill.slug}): ${description}${origin}`
        },
        'Search all your skills by name, slug or description with skill_list. Read a known /slug directly with skill_read, even if it is missing from this list.'
    )
    const index = `You have these skills available. Read the full procedure with the skill_read tool before using one. A skill can bundle extra files (typically under references/); skill_read lists them and you read one with skill_read_file only when the procedure points you to it. When a message names a skill as /slug — for example /${skills[0].slug} — it points at the skill below with that slug, never at a file path or a shell command: read it with skill_read and follow it.\n\n${body}`
    return more ? `${index}\n\n${more}` : index
}
