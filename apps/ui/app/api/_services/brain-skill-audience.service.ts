import 'server-only'

import * as engine from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { AppError } from '@/lib/i18n/action-error'
import { keepHidden, mapAudienceCoworkers, mapCoworkerIds, type SkillAudience } from '@/lib/brain/skill-audience'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, type BrainCoworker, type BrainSkill } from '@rerun/contracts'

export type AudienceCoworker = { id: string; name: string; handle: string | null; spaceId: string; engineAgentId: string }
export type AudienceDirectory = { coworkers: AudienceCoworker[]; boxes: { id: string; name: string | null }[] }

// Every coworker and Box of the workspace, whoever asks: an audience names ids the person may not see,
// and those stay as they are when they save it. The Chief of Staff is in it under `foreman`, its id on
// the engine, on its card and in list_agents, so an audience that names it keeps it.
export async function readAudienceDirectory(workspaceId: number): Promise<AudienceDirectory> {
    const supabase = createServiceRoleClient()
    const [agents, spaces, hasChief] = await Promise.all([
        selectMany(supabase, 'agents', ['id', 'kind', 'name', 'handle', 'space_id', 'engine_agent_id'] as const, { workspace_id: workspaceId, kind: ['coworker', 'foreman'] }),
        selectMany(supabase, 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId }),
        workspaceHasChiefOfStaff(workspaceId),
    ])
    if (agents.error) throw agents.error
    if (spaces.error) throw spaces.error
    const rows = agents.data ?? []
    // A coworker outside every Box still has its place in an audience that names it: no Box to match.
    const coworkers = rows.flatMap((agent): AudienceCoworker[] =>
        agent.kind !== 'foreman' && agent.engine_agent_id ? [{ id: agent.id, name: agent.name, handle: agent.handle ?? null, spaceId: agent.space_id ?? '', engineAgentId: agent.engine_agent_id }] : []
    )
    // Its row is written the first time it is asked for: until then it keeps its default name.
    const chiefName = rows.find(agent => agent.kind === 'foreman')?.name ?? FOREMAN_DISPLAY_NAME
    const chief: AudienceCoworker[] = hasChief ? [{ id: FOREMAN_AGENT_ID, name: chiefName, handle: null, spaceId: '', engineAgentId: FOREMAN_AGENT_ID }] : []
    return { coworkers: [...coworkers, ...chief], boxes: (spaces.data ?? []).map(space => ({ id: space.id, name: space.name?.trim() || null })) }
}

// The Chief of Staff as a screen names it in an audience, when the workspace has one.
export function chiefOfStaffIn(directory: AudienceDirectory): BrainCoworker | null {
    const chief = directory.coworkers.find(coworker => coworker.id === FOREMAN_AGENT_ID)
    return chief ? { id: chief.id, name: chief.name, handle: null, spaceId: '' } : null
}

export const engineToHub = (directory: AudienceDirectory) => new Map(directory.coworkers.map(coworker => [coworker.engineAgentId, coworker.id]))
export const hubToEngine = (directory: AudienceDirectory) => new Map(directory.coworkers.map(coworker => [coworker.id, coworker.engineAgentId]))

// The skill as the screen reads it: its audience and its editors in the hub's ids.
export function hubSkillOf(skill: BrainSkill, directory: AudienceDirectory): BrainSkill {
    const ids = engineToHub(directory)
    return { ...skill, audience: mapAudienceCoworkers(skill.audience, ids), editors: mapCoworkerIds(skill.editors, ids) }
}

export function engineAudienceOf(audience: SkillAudience, directory: AudienceDirectory): SkillAudience {
    return mapAudienceCoworkers(audience, hubToEngine(directory))
}

export async function requireSkillAudience(conn: EngineConnection): Promise<void> {
    if (!(await engine.supportsBrainSkillAudience(conn))) throw new AppError('brainSkillAudienceOutdated')
}

// Saves which coworkers may change what a skill says, in the hub's ids. Only an admin calls it, and an
// admin sees every coworker: the list is taken as it is. The Chief of Staff is never one of them: it
// changes a skill of the Brain through the hub, once the user approved (RER-1765).
export async function saveSkillEditors(params: { conn: EngineConnection; workspaceId: number; slug: string; editors: string[] }): Promise<BrainSkill> {
    if (!(await engine.supportsBrainSkillEditors(params.conn))) throw new AppError('brainSkillEditorsOutdated')
    const directory = await readAudienceDirectory(params.workspaceId)
    const editors = params.editors.filter(id => id !== FOREMAN_AGENT_ID)
    return hubSkillOf(await engine.setBrainSkillEditors(params.conn, params.slug, mapCoworkerIds(editors, hubToEngine(directory))), directory)
}

// Saves who uses a skill, in the hub's ids. The Boxes and coworkers the person cannot see keep their
// place in the audience.
export async function saveSkillAudience(params: {
    conn: EngineConnection
    workspaceId: number
    slug: string
    audience: SkillAudience
    visible: { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> } | 'all'
}): Promise<BrainSkill> {
    await requireSkillAudience(params.conn)
    const [directory, current] = await Promise.all([readAudienceDirectory(params.workspaceId), engine.readBrainSkill(params.conn, params.slug)])
    const known = new Set(directory.boxes.map(box => box.id))
    const asked = params.audience && { boxes: params.audience.boxes.filter(id => known.has(id)), coworkers: params.audience.coworkers }
    const next = params.visible === 'all' ? asked : keepHidden(hubSkillOf(current, directory).audience, asked, params.visible)
    return hubSkillOf(await engine.setBrainSkillAudience(params.conn, params.slug, engineAudienceOf(next, directory)), directory)
}
