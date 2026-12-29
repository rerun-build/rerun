import { beforeEach, describe, expect, it, vi } from 'vitest'

import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { createAgent as engineCreateAgent, duplicateAgent as engineDuplicateAgent, importAgentArchive } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectSingle } from '@/supabase/supabase-helpers'

import { createAgent, duplicateAgent, importAgent } from './agent.service'

vi.mock('@/lib/engine/client', () => ({
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
    duplicateAgent: vi.fn(),
    importAgentArchive: vi.fn(),
    listSchedules: vi.fn(),
    patchAgent: vi.fn(),
    updateSchedule: vi.fn(),
}))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<object>()), enforce: vi.fn(), readSpaceAccess: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionAt: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectSingle: vi.fn(), selectMaybeSingle: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerChange: vi.fn(), emitCoworkerDeleted: vi.fn() }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn().mockResolvedValue(true) }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn().mockResolvedValue('conn') }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn().mockResolvedValue('conn') }))
vi.mock('@/app/api/_services/agent-timezone.service', () => ({ workspaceTimezoneFor: vi.fn().mockResolvedValue(null) }))
vi.mock('@/app/api/_services/coworker-language.service', () => ({ coworkerLanguageFor: vi.fn().mockResolvedValue(null) }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: vi.fn() }))

const WORKSPACE_ID = 42
const actor = { kind: 'workspace', workspaceId: WORKSPACE_ID } as const
const target = { actor, workspaceId: WORKSPACE_ID, spaceId: 'box-1', position: { col: 1, row: 1 } }
const insert = vi.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'row-1' }, error: null }) }) })
const supabase = { from: () => ({ insert }) }
const LOOK = { eyes: 'wink', mouth: 'smile', color: '#4fb800', image: { id: 'img-1', url: 'https://example.supabase.co/storage/v1/object/public/coworker-images/org-1/library/a.webp' } }

function reportedOrigin() {
    expect(reportWorkspaceEvent).toHaveBeenCalledOnce()
    const [, workspaceId, event, properties] = vi.mocked(reportWorkspaceEvent).mock.calls[0]
    expect([workspaceId, event, (properties as { workspace_id: number }).workspace_id]).toEqual([WORKSPACE_ID, 'coworker_created', WORKSPACE_ID])
    return (properties as { origin: string }).origin
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(createServiceRoleClient).mockReturnValue(supabase as never)
    vi.mocked(selectMany).mockResolvedValue({ data: [], error: null } as never)
})

describe('coworker_created', () => {
    it('reports a coworker built from nothing as blank', async () => {
        vi.mocked(engineCreateAgent).mockResolvedValue({ id: 'eng-1' } as never)

        await createAgent({ ...target, name: 'Analyst' })

        expect(reportedOrigin()).toBe('blank')
    })

    it('reports a template install as template, and a share link as share', async () => {
        vi.mocked(importAgentArchive).mockResolvedValue({ id: 'eng-1', description: '' } as never)

        await importAgent({ ...target, archive: new Blob(), name: 'Analyst', handle: 'analyst', templateId: 'tpl-1', keepRoutinesOff: false, keepWebhooksOff: false, dropCommandServers: false })
        expect(reportedOrigin()).toBe('template')

        vi.mocked(reportWorkspaceEvent).mockClear()
        await importAgent({ ...target, archive: new Blob(), name: 'Analyst', handle: 'analyst', keepRoutinesOff: true, keepWebhooksOff: false, dropCommandServers: true })
        expect(reportedOrigin()).toBe('share')
    })

    it('reports a copy as duplicate', async () => {
        vi.mocked(selectSingle).mockResolvedValue({ data: { name: 'Analyst', space_id: 'box-1', engine_agent_id: 'eng-1', description: null, template_id: null, workspace_id: WORKSPACE_ID }, error: null } as never)
        vi.mocked(engineDuplicateAgent).mockResolvedValue({ id: 'eng-2', description: '', schedules: [], triggers: [] } as never)

        await duplicateAgent({ actor, agentRowId: 'row-0', workspaceId: WORKSPACE_ID, spaceId: 'box-1', position: target.position })

        expect(reportedOrigin()).toBe('duplicate')
    })
})

describe('the look a new coworker wears', () => {
    it('writes the look an import hands it, and none when it hands nothing', async () => {
        vi.mocked(importAgentArchive).mockResolvedValue({ id: 'eng-1', description: '' } as never)

        await importAgent({ ...target, archive: new Blob(), name: 'Analyst', handle: 'analyst', templateId: 'tpl-1', look: LOOK as never, keepRoutinesOff: false, keepWebhooksOff: false, dropCommandServers: false })
        await importAgent({ ...target, archive: new Blob(), name: 'Analyst', handle: 'analyst', keepRoutinesOff: true, keepWebhooksOff: false, dropCommandServers: true })

        expect(insert.mock.calls.map(([row]) => row.look)).toEqual([LOOK, null])
    })

    it('gives a copy the look of its source, picture included', async () => {
        vi.mocked(selectSingle).mockResolvedValue({ data: { name: 'Analyst', space_id: 'box-1', engine_agent_id: 'eng-1', description: null, template_id: null, workspace_id: WORKSPACE_ID, look: LOOK }, error: null } as never)
        vi.mocked(engineDuplicateAgent).mockResolvedValue({ id: 'eng-2', description: '', schedules: [], triggers: [] } as never)

        await duplicateAgent({ actor, agentRowId: 'row-0', workspaceId: WORKSPACE_ID, spaceId: 'box-1', position: target.position })

        expect(insert.mock.calls[0][0].look).toEqual(LOOK)
    })
})
