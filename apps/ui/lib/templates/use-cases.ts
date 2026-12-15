import type { TemplateAgent, TemplateConnector } from '@rerun/contracts'
import { capitalize } from '@/lib/data/friendly-columns'
import type { LibraryTemplate } from './library'

// One task a coworker of the catalogue knows how to do: a skill, seen by someone who has not hired
// that coworker yet.
export type UseCase = {
    // A skill carries no identifier of its own, so this one only holds for the catalogue in memory.
    id: string
    name: string
    summary: string
    agent: TemplateAgent
    template: LibraryTemplate
    connectors: TemplateConnector[]
}

export type CoworkerUseCases = { agent: TemplateAgent; useCases: UseCase[] }

// The use cases closest in meaning to a search, closest first, as `/api/use-case-search` returns them.
export type UseCaseRanking = Array<{ id: string; score: number }>

// A few older templates kept the folder name of the skill instead of a title.
function useCaseName(skillName: string): string {
    return /^[a-z0-9]+(-[a-z0-9]+)+$/.test(skillName) ? capitalize(skillName.replaceAll('-', ' ')) : skillName
}

// A skill's description tells the coworker when to pick it up ("Use when asked to chase an invoice,
// or to…"). Someone browsing wants what it does, so the first sentence alone is kept, without that.
export function useCaseSummary(description: string): string {
    const [first = ''] = description.trim().split(/(?<=[.!?])\s/)
    const task = first.replace(/[,;]? and (for [^,;.]+ )?on the (daily|weekly|monthly|quarterly|yearly)\b[^.]*/i, '')
    const asked = task.replace(/^use when(ever)? asked (to |for |about )?/i, '')
    if (asked === task) return capitalize(task.replace(/^use (?=when|(?:after|for)\b)/i, ''))
    return capitalize(/^use when(ever)? asked to /i.test(task) ? asked.replace(/(,? or) to /g, '$1 ') : asked)
}

export function coworkerUseCases(template: LibraryTemplate): CoworkerUseCases[] {
    return template.agents.map(agent => {
        const connectors = template.connectors.filter(connector => agent.connectorSlugs.includes(connector.slug))
        return {
            agent,
            useCases: agent.skills.map((skill, index) => ({
                id: `${template.slug}:${agent.key}:${index}`,
                name: useCaseName(skill.name),
                summary: useCaseSummary(skill.description),
                agent,
                template,
                connectors,
            })),
        }
    })
}

// What a search by meaning compares the query with: the task, then who does it and with which apps.
export function useCaseDocument(useCase: UseCase): string {
    const apps = useCase.connectors.map(connector => connector.name).join(', ')
    return [useCase.name, useCase.summary, [useCase.agent.name, useCase.agent.role].filter(Boolean).join(', '), apps].filter(Boolean).join('\n')
}

function matchesUseCase(useCase: UseCase, query: string): boolean {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return [useCase.name, useCase.summary, useCase.agent.name, ...useCase.connectors.map(connector => connector.name)].some(field => field.toLowerCase().includes(q))
}

// One use case of each coworker, then the second of each: six in a row from the same one would hide
// how wide the list is.
function interleave(groups: CoworkerUseCases[]): UseCase[] {
    const deepest = Math.max(0, ...groups.map(group => group.useCases.length))
    return Array.from({ length: deepest }, (_, index) => groups.flatMap(group => group.useCases[index] ?? [])).flat()
}

// With a ranking, the order is the ranking's, and a use case whose text holds the query word for word
// follows it even when the ranking left it out: a name typed as it is written is never lost.
export function findUseCases(
    coworkers: CoworkerUseCases[],
    { query, connectorSlugs, ranking }: { query: string; connectorSlugs: string[]; ranking?: UseCaseRanking | null },
): UseCase[] {
    const usesApp = (useCase: UseCase) => connectorSlugs.length === 0 || useCase.connectors.some(connector => connectorSlugs.includes(connector.slug))
    if (!ranking) return interleave(coworkers.map(coworker => ({ ...coworker, useCases: coworker.useCases.filter(useCase => usesApp(useCase) && matchesUseCase(useCase, query)) })))

    const candidates = coworkers.flatMap(coworker => coworker.useCases).filter(usesApp)
    const byId = new Map(candidates.map(useCase => [useCase.id, useCase]))
    const ranked = ranking.flatMap(({ id }) => byId.get(id) ?? [])
    const rankedIds = new Set(ranked.map(useCase => useCase.id))
    return [...ranked, ...candidates.filter(useCase => !rankedIds.has(useCase.id) && matchesUseCase(useCase, query))]
}
