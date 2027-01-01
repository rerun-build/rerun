import { hashedBuddyLook } from '@rerun/ui/iso-grid/buddy-look'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({ look: null as unknown, fake: null as unknown as FakeSupabase }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.fake.client }))
vi.mock('@/lib/apps/slack/profile', () => ({ followCoworkerInSlack: vi.fn(async () => {}) }))
vi.mock('@/lib/apps/teams/refresh', () => ({ followCoworkerInTeams: vi.fn(async () => {}) }))

const { setAgentLook, setAgentPicture } = await import('./agent.service')

const BUDDY = { eyes: 'googly', mouth: 'smile', color: '#7a2cf5' } as const
const TEAL = { id: 'base-contrast-teal', url: '/coworker-images/contrast/teal.webp' }
const OWN = { id: 'upload-agent-1-x', url: 'https://cdn.test/coworker-images/org/agents/agent-1/a.webp' }

const written = () => state.fake.writes('agents').map(write => (write.payload as { look: unknown }).look)

beforeEach(() => {
    state.look = null
    state.fake = fakeSupabase((table, calls) => (table === 'agents' && !writeMethodOf(calls) ? { data: { look: state.look } } : undefined))
})

describe('the picture of a coworker of a white label workspace', () => {
    it('is put on a coworker nobody dressed over the look its id hashes to', async () => {
        await setAgentPicture('agent-1', { image: TEAL })
        expect(written()).toEqual([{ ...hashedBuddyLook('agent-1'), image: TEAL }])
    })

    it('keeps the picture uploaded for it when it wears one of the library, and takes both back to its initials', async () => {
        state.look = { ...BUDDY, image: OWN, upload: OWN }
        await setAgentPicture('agent-1', { image: TEAL })
        await setAgentPicture('agent-1', { image: null })
        expect(written()).toEqual([
            { ...BUDDY, image: TEAL, upload: OWN },
            { ...BUDDY, upload: OWN },
        ])
    })

    it('stays when the look is changed from anywhere else, which cannot set a picture of its own', async () => {
        state.look = { ...BUDDY, image: TEAL }
        await setAgentLook('agent-1', { ...BUDDY, color: '#0f52ff', image: { id: 'forged', url: 'https://evil.test/x.png' } })
        await setAgentLook('agent-1', null)
        expect(written()).toEqual([
            { ...BUDDY, color: '#0f52ff', image: TEAL },
            { ...hashedBuddyLook('agent-1'), image: TEAL },
        ])
    })

    it('leaves a Rerun workspace’s look as it was sent', async () => {
        await setAgentLook('agent-1', BUDDY)
        await setAgentLook('agent-1', null)
        expect(written()).toEqual([BUDDY, null])
    })
})
