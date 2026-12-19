import { clipMemoryContent, type Provider } from '@rerun/contracts'
import { z } from 'zod'
import { modelFor, type ModelOverride } from '../agents/providers.js'
import { ensureCliAuth } from '../connections/cli-auth.js'
import { generateStructured } from '../agents/structured.js'
import { writeMemory, updateMemory, deleteMemory, recallMemory, type RecalledMemory } from '../memory/store.js'
import { skillIndexLines } from '../skills/index.js'
import type { SkillSummary } from '../skills/loader.js'
import { listUsableSkillSummaries } from '../skills/brain.js'
import { logger } from '../lib/logger.js'
import type { LoadedAgent } from '../agents/types.js'

const CURATOR_TIMEOUT_MS = 10 * 60 * 1000
// The related memories shown to the curator, across the turns it reads.
const MAX_RELATED = 10

export const curationSchema = z.object({
    memories: z
        .array(
            z.object({
                content: z.string().describe('The durable, self-contained fact to remember'),
                updateId: z
                    .string()
                    .nullable()
                    .describe('If this fact updates or supersedes one of the existing related memories shown to you, set it to that memory id. Otherwise null to store a new memory.'),
            }),
        )
        .describe('The durable, standalone facts or standing preferences worth remembering across conversations, never a rule about how the work is done even when phrased as a preference; an empty array when nothing is worth keeping'),
    obsoleteIds: z.array(z.string()).describe('Ids of existing related memories now wrong or fully contradicted by this exchange, which should be deleted; return an empty array when none are obsolete'),
})

// One turn of a conversation: what the person wrote, and what the coworker answered.
export type Exchange = { user: string; assistant: string }

export function curatorPrompt({ exchanges, existing, skills }: { exchanges: Exchange[]; existing: RecalledMemory[]; skills: SkillSummary[] }): string {
    const skillsBlock = skills.length
        ? `\n\nThese skills already govern how this coworker works, so anything belonging to one of them is not a memory:\n${skillIndexLines(skills, (skill, name, description) => `- ${name} (slug: ${skill.slug}): ${description}`)}`
        : ''
    const existingBlock = existing.length
        ? `\n\nExisting related memories you already hold. You may UPDATE one in place by returning its id, or mark some obsolete to delete:\n${existing.map(m => `- [${m.id}] (${m.kind}) ${clipMemoryContent(m.content)}`).join('\n')}`
        : ''

    const conversation = exchanges.map(({ user, assistant }) => `User: ${user}\n\nAssistant: ${assistant}`).join('\n\n---\n\n')
    return `Review ${exchanges.length === 1 ? 'this exchange' : 'these exchanges'} and decide what is worth remembering for the future.\n\n${conversation}\n\nReturn a durable memory for each lasting fact that emerged, or none. Anything that says how the work is done belongs in a skill, not in memory: a procedure, a checklist, a workflow, an output format, a calibre or length target, a naming or style convention, a rule for a recurring task, or a correction of what the assistant just produced. Leave all of it out, even when it is phrased as a preference, and never fold it into an existing memory through updateId. Memory is the fallback for what no skill governs: standalone facts and standing preferences. If an exchange corrects or refines one of the existing related memories shown to you, update it in place by returning its id rather than storing a duplicate.${skillsBlock}${existingBlock}`
}

// The small model of the run's own path, which bills its input far below the others: what the curator
// reads is short and its question a narrow one. A run already on it keeps it.
const SMALL_MODELS: Partial<Record<Provider, (model: string) => string | undefined>> = {
    rerun: () => 'rerun-fast',
    anthropic: () => 'claude-haiku-5-5',
    claude: () => 'claude-haiku-5-5',
    openai: () => 'gpt-6-luna',
    codex: () => 'gpt-6-luna',
    openrouter: model => (model.startsWith('anthropic/') ? 'anthropic/claude-haiku-5.5' : model.startsWith('openai/') ? 'openai/gpt-6-luna' : undefined),
}

export function curatorModel(provider: Provider, model: string): string {
    return SMALL_MODELS[provider]?.(model) ?? model
}

export async function curate(agent: LoadedAgent, exchanges: Exchange[], override?: ModelOverride): Promise<void> {
    const cfg = agent.config.selfImprovement
    if (!cfg.autoMemory || exchanges.length === 0) return

    // One search per turn: a single one over ten turns would weigh only the first ones.
    const recalled = Promise.all(exchanges.map(({ user, assistant }) => recallMemory(agent, `${user}\n\n${assistant}`, 5, { reinforce: 'none', includeDormant: true }).catch(() => [])))
    const [existing, skills] = await Promise.all([
        recalled.then(lists => [...new Map(lists.flat().map(memory => [memory.id, memory])).values()].slice(0, MAX_RELATED)),
        agent.config.tools.skills ? listUsableSkillSummaries(agent.id).catch(() => []) : Promise.resolve([]),
    ])
    const knownIds = new Set(existing.map(m => m.id))

    const release = await ensureCliAuth(agent.resolved.provider, agent.resolved.connection)
    const prompt = curatorPrompt({ exchanges, existing, skills })
    const runModel = override?.model ?? agent.resolved.model
    const small = curatorModel(agent.resolved.provider, runModel)
    const ask = (model: string) => generateStructured({ model: modelFor(agent, { ...override, model }, undefined, undefined, { sessionId: `${agent.id}:curator` }), schema: curationSchema, prompt, abortSignal: AbortSignal.timeout(CURATOR_TIMEOUT_MS) })
    // A key or a plan that does not serve the small model leaves the curation to the run's own.
    const output = await ask(small)
        .catch(err => {
            if (small === runModel) throw err
            logger.warn({ err, agent: agent.id, model: small }, 'curator small model failed, trying the run model')
            return ask(runModel)
        })
        .finally(release)

    const updated = new Set(output.memories.flatMap(memory => (memory.updateId && knownIds.has(memory.updateId) ? [memory.updateId] : [])))
    for (const id of output.obsoleteIds) {
        if (knownIds.has(id) && !updated.has(id)) await deleteMemory(agent, id).catch(e => logger.warn({ err: e }, 'auto memory delete failed'))
    }
    for (const memory of output.memories) {
        const updateId = memory.updateId && knownIds.has(memory.updateId) ? memory.updateId : null
        if (updateId) await updateMemory(agent, updateId, memory.content).catch(e => logger.warn({ err: e }, 'auto memory update failed'))
        else await writeMemory(agent, memory.content, 'learned').catch(e => logger.warn({ err: e }, 'auto memory failed'))
    }
}
