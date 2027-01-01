// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { buttons, click, container, lastButton, reasonOf, render } from '@/ee/test/console-dom'

import { useHeldBy } from '../frame/WriteGuard'
import { ClientMachine, type MachinePerformance } from './ClientMachine'
import type { MachineResize } from './MachineSize'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)

const reading = { size: 'medium', diskGib: 60, usedDiskGib: 41, usage: { usedMemoryGib: 9, memoryGib: 16, cpuShare: 0.4, vcpus: 4 } } as const
const quietDay = Array<number>(24).fill(0)
const performance = (hours: number[] | null = quietDay, failedTasks = 0): MachinePerformance => ({ reading: hours ? reading : null, hours, failedTasks })
const resize = (overrides: Partial<MachineResize> = {}): MachineResize => ({ current: 'medium', machine: reading, storagePacks: 0, giftedStorageGib: 0, resizing: false, onResize: vi.fn(async () => ({ ok: true as const })), ...overrides })

function Machine({ size = resize(), day = performance(), unavailable }: { size?: MachineResize; day?: MachinePerformance; unavailable?: string }) {
    return <ClientMachine workspaceName="Acme" resize={size} performance={day} held={useHeldBy(null)} unavailable={unavailable} />
}

const card = (size: string) => {
    const found = buttons().find(candidate => candidate.hasAttribute('aria-pressed') && candidate.textContent?.startsWith(size))
    if (!found) throw new Error(`no card ${size}`)
    return found
}
const text = () => document.body.textContent

describe('the size of a client’s machine', () => {
    it('moves to a larger one, saying what it costs the organization and the machine', async () => {
        const onResize = vi.fn(async () => ({ ok: true as const }))
        await render(<Machine size={resize({ onResize })} />)
        await click(lastButton('Change size'))
        expect(lastButton('Machine size').disabled).toBe(true)
        await click(card('Large'))
        for (const line of ['$50 more a month, from today', 'Restarts once, in under a minute', 'Files, coworkers and chats stay.']) expect(text()).toContain(line)
        await click(lastButton('Move to Large'))
        expect(onResize).toHaveBeenCalledExactlyOnceWith('large')
    })

    it('says a smaller one costs less from the next bill, and moves the machine', async () => {
        await render(<Machine size={resize({ machine: { ...reading, usedDiskGib: 9 } })} />)
        await click(lastButton('Change size'))
        await click(card('Small'))
        for (const line of ['$20 less a month, from the next bill', 'Moves to a fresh machine, a few minutes offline']) expect(text()).toContain(line)
    })

    it('greys out one too small for what the machine holds', async () => {
        await render(<Machine />)
        await click(lastButton('Change size'))
        expect(card('Small').disabled).toBe(true)
        expect(await reasonOf(card('Small'))).toBe('It holds 41 GB, too much for 20 GB.')
        expect(card('Large').disabled).toBe(false)
    })

    it('never greys out the one it runs on, however full its disk', async () => {
        await render(<Machine size={resize({ current: 'small', machine: { size: 'small', diskGib: 20, usedDiskGib: 16 } })} />)
        await click(lastButton('Change size'))
        expect(card('Small').disabled).toBe(false)
        expect(card('Medium').disabled).toBe(false)
    })

    it('counts the storage it was given in the disk of a smaller one', async () => {
        await render(<Machine size={resize({ giftedStorageGib: 40 })} />)
        await click(lastButton('Change size'))
        expect(card('Small').disabled).toBe(false)
    })

    it('stays as it is while the machine is being resized', async () => {
        await render(<Machine size={resize({ resizing: true })} />)
        expect(text()).toContain('Being resized, ready in a few minutes')
        await click(lastButton('Change size'))
        expect(card('Large').disabled).toBe(true)
        expect(await reasonOf(card('Large'))).toBe('Being resized, ready in a few minutes')
    })

    it('waits for an archived client to come back', async () => {
        await render(<Machine unavailable="Restore this workspace first" />)
        expect(await reasonOf(lastButton('Change size'))).toBe('Restore this workspace first')
    })
})

describe('how it holds up', () => {
    it('says nothing went wrong in the last day', async () => {
        await render(<Machine />)
        expect(container.textContent).toContain('No overload in the last 24 hours')
    })

    it('tells how long it was overloaded and the tasks that failed', async () => {
        await render(<Machine day={performance([...quietDay.slice(1), 30], 2)} />)
        expect(container.textContent).toMatch(/Overloaded .+ in the last 24 hours · 2 tasks failed/)
    })

    it('waits for the machine to run before it tells anything', async () => {
        await render(<Machine day={performance(null)} />)
        expect(container.textContent).toContain('Figures show once the machine runs')
    })
})
