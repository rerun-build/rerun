// @vitest-environment happy-dom
import type { TeamActivities } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AgentStatus, IsoAgent } from '@/lib/board/types'

const readBootPart = vi.hoisted(() => vi.fn())
vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPart }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    const translators = new Map<string, unknown>()
    return {
        useLocale: () => 'en',
        useTranslations: (namespace: string) => {
            if (!translators.has(namespace)) translators.set(namespace, createTranslator({ locale: 'en', messages, namespace: namespace as never }))
            return translators.get(namespace)
        },
    }
})
// What a tile draws has its own test: here, only what it is told.
vi.mock('@/components/workspace-view/CoworkerTile', () => ({ CoworkerTile: ({ agent, activity }: { agent: IsoAgent; activity?: { label: string } }) => createElement('p', null, `${agent.name}: ${activity?.label ?? 'no activity'}`) }))

const { CoworkerActivities, LiveCoworkerTile } = await import('./LiveCoworkerTile')

MotionGlobalConfig.skipAnimations = true

type Row = { id: string; status: AgentStatus; rowId?: string; machine?: 'restarting'; disabledAt?: string }
const tile = ({ id, status, rowId, machine, disabledAt = undefined }: Row) => (
    <LiveCoworkerTile key={id} rowId={rowId} agent={{ id, name: id, status, disabledAt: disabledAt ?? null } as IsoAgent} preview={undefined} viewerId="me" selected={false} unseen={false} onOpen={() => {}} actions={{}} machine={machine as never} />
)

let container: HTMLDivElement
let root: Root
const show = (rows: Row[], onScreen = true) => act(async () => root.render(<CoworkerActivities onScreen={onScreen}>{rows.map(tile)}</CoworkerActivities>))
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(4_000)))
const lines = () => [...container.querySelectorAll('p')].map(line => line.textContent)
const answer = (activities: TeamActivities['activities']): TeamActivities => ({ activities })

beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    root = createRoot(container)
    readBootPart.mockReset().mockResolvedValue(
        answer([
            { agentId: 'mia', doing: { phase: 'tool', tool: 'web_search' } },
            { agentId: 'hugo', doing: { phase: 'writing' } },
            { agentId: 'chief-row', doing: { phase: 'thinking' } },
        ])
    )
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
})

describe('LiveCoworkerTile', () => {
    it('reads once for the whole list, and tells each tile at work what its coworker does', async () => {
        await show([{ id: 'mia', status: 'working' }, { id: 'hugo', status: 'working' }, { id: 'lea', status: 'idle' }, { id: 'foreman', rowId: 'chief-row', status: 'working' }])
        expect(readBootPart.mock.calls).toEqual([['teamActivity']])
        expect(lines()).toEqual(['mia: Searching the web', 'hugo: Writing', 'lea: no activity', 'foreman: Thinking'])
        await tick()
        expect(readBootPart).toHaveBeenCalledTimes(2)
    })

    it('asks nothing while no tile on screen is at work, or while something covers the list', async () => {
        await show([])
        await show([{ id: 'mia', status: 'idle' }, { id: 'hugo', status: 'working', disabledAt: '2027-01-01T00:00:00Z' }, { id: 'lea', status: 'working', machine: 'restarting' }])
        await show([{ id: 'mia', status: 'working' }], false)
        await tick()
        expect(readBootPart).not.toHaveBeenCalled()
    })

    it('stops asking once the last one at work is done or leaves the list', async () => {
        await show([{ id: 'mia', status: 'working' }, { id: 'hugo', status: 'working' }])
        await show([{ id: 'mia', status: 'idle' }])
        expect(lines()).toEqual(['mia: no activity'])
        await tick()
        expect(readBootPart).toHaveBeenCalledTimes(1)
    })

    it('leaves the line as it was when the read fails or never answers', async () => {
        readBootPart.mockRejectedValue(new Error('no answer'))
        await show([{ id: 'mia', status: 'working' }])
        await tick()
        expect(lines()).toEqual(['mia: no activity'])
        readBootPart.mockReturnValue(new Promise(() => {}))
        await tick()
        expect(lines()).toEqual(['mia: no activity'])
    })

    it('never asks twice at once, and comes back to the title while an answer is late', async () => {
        await show([{ id: 'mia', status: 'working' }])
        let reply = (_: TeamActivities) => {}
        readBootPart.mockImplementation(() => new Promise<TeamActivities>(resolve => (reply = resolve)))
        await tick()
        await tick()
        await tick()
        expect(readBootPart).toHaveBeenCalledTimes(2)
        expect(lines()).toEqual(['mia: no activity'])

        await act(async () => reply(answer([{ agentId: 'mia', doing: { phase: 'thinking' } }])))
        expect(lines()).toEqual(['mia: Thinking'])
        await tick()
        expect(readBootPart).toHaveBeenCalledTimes(3)
    })
})
