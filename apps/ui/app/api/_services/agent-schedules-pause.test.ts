import { selectSingle } from '@/supabase/supabase-helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listSchedules, updateSchedule } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { pauseAgentSchedules } from './agent.service'

vi.mock('@/lib/engine/client', () => ({
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
    duplicateAgent: vi.fn(),
    importAgentArchive: vi.fn(),
    listSchedules: vi.fn(),
    patchAgent: vi.fn(),
    updateSchedule: vi.fn(),
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectSingle: vi.fn() }))
vi.mock('@/lib/copy-name', () => ({ duplicateAgentName: vi.fn() }))
vi.mock('./capacity.service', () => ({ PLAN_LIMIT_REASON: 'plan_limit', hasFreeAgentSlot: vi.fn() }))
vi.mock('./space.service', () => ({ getSpaceConnection: vi.fn().mockResolvedValue('conn') }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn().mockResolvedValue('conn') }))

describe('pauseAgentSchedules', () => {
    const update = vi.fn()
    const eq = vi.fn()

    beforeEach(() => {
        vi.clearAllMocks()
        eq.mockResolvedValue({ error: null })
        update.mockReturnValue({ eq })
        vi.mocked(createServiceRoleClient).mockReturnValue({ from: () => ({ update }) } as never)
    })

    it('records only the schedules that were running', async () => {
        vi.mocked(selectSingle).mockResolvedValue({ data: { engine_agent_id: 'eng1', workspace_id: 7, disabled_schedule_slugs: [] } } as never)
        vi.mocked(listSchedules).mockResolvedValue([
            { slug: 'daily', enabled: true },
            { slug: 'off-by-hand', enabled: false },
        ] as never)

        await pauseAgentSchedules('a1')

        expect(updateSchedule).toHaveBeenCalledWith('conn', 'eng1', 'daily', { enabled: false })
        expect(updateSchedule).not.toHaveBeenCalledWith('conn', 'eng1', 'off-by-hand', expect.anything())
        expect(update).toHaveBeenCalledWith({ disabled_schedule_slugs: ['daily'] })
    })

    it('keeps what an earlier pass paused when it runs again', async () => {
        vi.mocked(selectSingle).mockResolvedValue({ data: { engine_agent_id: 'eng1', workspace_id: 7, disabled_schedule_slugs: ['daily'] } } as never)
        vi.mocked(listSchedules).mockResolvedValue([
            { slug: 'daily', enabled: false },
            { slug: 'weekly', enabled: true },
        ] as never)

        await pauseAgentSchedules('a1')

        expect(update).toHaveBeenCalledWith({ disabled_schedule_slugs: ['daily', 'weekly'] })
    })
})
