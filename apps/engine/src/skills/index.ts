import { listBrainSkillSummariesFor, listUsableSkillSummaries } from './brain.js'

const MORE_IN_BRAIN = 'The company Brain holds skills you do not use yet: when none of yours fits a task, look with skill_brain_list and join one with skill_brain_join before writing your own.'

// `offersBrain` is false for a coworker whose skill writing is off: it cannot join a skill of the Brain.
export async function buildSkillIndex(agentId: string, { offersBrain = true }: { offersBrain?: boolean } = {}): Promise<string> {
    const [skills, unused] = await Promise.all([listUsableSkillSummaries(agentId), offersBrain ? listBrainSkillSummariesFor(agentId, false) : []])
    const taken = new Set(skills.map(s => s.slug))
    const more = unused.some(s => !taken.has(s.slug)) ? MORE_IN_BRAIN : ''
    if (skills.length === 0) return more
    const lines = skills.map(s => `- ${s.name} (slug: ${s.slug}): ${s.description}${s.fromBrain ? (s.editor ? ' [shared from the Brain, you can edit it]' : ' [shared from the Brain]') : ''}`)
    const index = `You have these skills available. Read the full procedure with the skill_read tool before using one. A skill can bundle extra files (typically under references/); skill_read lists them and you read one with skill_read_file only when the procedure points you to it. When a message names a skill as /slug — for example /${skills[0].slug} — it points at the skill below with that slug, never at a file path or a shell command: read it with skill_read and follow it.\n\n${lines.join('\n')}`
    return more ? `${index}\n\n${more}` : index
}
