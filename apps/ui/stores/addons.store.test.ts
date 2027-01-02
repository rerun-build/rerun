import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readAddonsAction, readMachineAddonsAction, readSlackChannelsAction, saveAddonAction } from '@/app/api/_actions/addons.actions'
import { withEvent, withMailLevelForAll, type AddonView } from '@/components/addons/addon'

vi.mock('@/app/api/_actions/addons.actions', () => ({ readAddonsAction: vi.fn(), readMachineAddonsAction: vi.fn(), readSlackChannelsAction: vi.fn(), readTeamsChannelsAction: vi.fn(), saveAddonAction: vi.fn() }))
vi.mock('@/app/api/_actions/coworker-email.actions', () => ({ saveWorkspaceInboundMailAction: vi.fn() }))

const WORKSPACE = 7
const ROW = { id: 'ada', accountId: 'conn-a' }

const view = (over: Partial<AddonView>): AddonView => ({ slug: 'linkedin', connected: true, accounts: [], coworkers: [], team: [], rules: {}, cost: null, ...over })
const LINKEDIN = view({ coworkers: [{ ...ROW, name: 'Ada', events: [] }] })
const MEETINGS = view({ slug: 'meetings' })

const ok = <T,>(value: T) => ({ ok: true as const, value })

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(done => (resolve = done))
    return { promise, resolve }
}

async function freshStore() {
    vi.resetModules()
    return (await import('./addons.store')).useAddonsStore
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(readAddonsAction).mockResolvedValue(ok([LINKEDIN, { ...MEETINGS, machine: 'loading' }]))
    vi.mocked(readMachineAddonsAction).mockResolvedValue(ok([MEETINGS]))
    vi.mocked(saveAddonAction).mockResolvedValue(ok(null))
})

const slugs = (addons: AddonView[] | null) => addons?.map(addon => [addon.slug, addon.machine])

describe('reading the add-ons', () => {
    it('shows what the hub holds first, then what the machine answers', async () => {
        const machine = deferred<Awaited<ReturnType<typeof readMachineAddonsAction>>>()
        vi.mocked(readMachineAddonsAction).mockReturnValue(machine.promise)
        const store = await freshStore()
        const loading = store.getState().load(WORKSPACE)
        await vi.waitFor(() => expect(slugs(store.getState().addons)).toEqual([['linkedin', undefined], ['meetings', 'loading']]))
        machine.resolve(ok([MEETINGS]))
        await loading
        expect(slugs(store.getState().addons)).toEqual([['linkedin', undefined], ['meetings', undefined]])
    })

    it('greys what the machine did not answer', async () => {
        vi.mocked(readMachineAddonsAction).mockRejectedValue(new Error('down'))
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        expect(slugs(store.getState().addons)).toEqual([['linkedin', undefined], ['meetings', 'off']])
    })

    it('glances without asking the machine, nor undoing what it said', async () => {
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        await store.getState().glance(WORKSPACE)
        expect(readMachineAddonsAction).toHaveBeenCalledTimes(1)
        expect(slugs(store.getState().addons)).toEqual([['linkedin', undefined], ['meetings', undefined]])
    })

    it('leaves the machine its say when the menu glances while the page reads', async () => {
        const machine = deferred<Awaited<ReturnType<typeof readMachineAddonsAction>>>()
        vi.mocked(readMachineAddonsAction).mockReturnValue(machine.promise)
        const store = await freshStore()
        const loading = store.getState().load(WORKSPACE)
        await store.getState().glance(WORKSPACE)
        machine.resolve(ok([MEETINGS]))
        await loading
        expect(readAddonsAction).toHaveBeenCalledTimes(1)
        expect(slugs(store.getState().addons)?.[1]).toEqual(['meetings', undefined])
    })
})

describe('the channels of Slack', () => {
    const CHANNEL = { id: 'C1', name: '#general', accountId: 'conn-s' }
    const placesOf = (addons: AddonView[] | null) => addons?.find(addon => addon.slug === 'slack')?.places

    it('stay as last read when Slack does not answer', async () => {
        vi.mocked(readAddonsAction).mockResolvedValue(ok([view({ slug: 'slack' })]))
        vi.mocked(readSlackChannelsAction).mockResolvedValueOnce(ok([CHANNEL])).mockRejectedValueOnce(new Error('down'))
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        await store.getState().loadChannels('slack')
        await store.getState().loadChannels('slack')
        expect(placesOf(store.getState().addons)).toEqual([CHANNEL])
    })
})

describe('changing an add-on', () => {
    const eventsOf = (addons: AddonView[] | null) => addons?.find(addon => addon.slug === 'linkedin')?.coworkers[0].events

    it('shows it at once and saves it behind', async () => {
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        const changing = store.getState().change(withEvent(LINKEDIN, ROW, 'message', true))
        expect(eventsOf(store.getState().addons)).toEqual(['message'])
        await expect(changing).resolves.toBeNull()
        expect(saveAddonAction).toHaveBeenCalledWith({ kind: 'events', addon: 'linkedin', coworkerId: 'ada', accountId: 'conn-a', events: ['message'] })
    })

    it('puts it back when the hub turns it down', async () => {
        vi.mocked(saveAddonAction).mockResolvedValue({ ok: false, error: 'no' } as never)
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        await expect(store.getState().change(withEvent(LINKEDIN, ROW, 'message', true))).resolves.toMatchObject({ error: 'no' })
        await vi.waitFor(() => expect(eventsOf(store.getState().addons)).toEqual([]))
    })

    it('shows what was kept when one coworker of several was refused', async () => {
        const email = view({ slug: 'email', coworkers: [{ id: 'ada', name: 'Ada', events: ['mail'], mail: 'open' }, { id: 'bob', name: 'Bob', events: [], mail: 'open' }] })
        const partly = { ...email, coworkers: [{ ...email.coworkers[0], mail: 'strict' as const }, email.coworkers[1]] }
        vi.mocked(readAddonsAction).mockResolvedValueOnce(ok([email])).mockResolvedValue(ok([partly]))
        vi.mocked(saveAddonAction).mockResolvedValue({ ok: false, error: 'no' } as never)
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        await expect(store.getState().change(withMailLevelForAll(email, 'strict'))).resolves.toMatchObject({ error: 'no' })
        expect(saveAddonAction).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(store.getState().addons?.find(addon => addon.slug === 'email')?.coworkers).toEqual(partly.coworkers))
    })

    it('reads again what a change made while the page was reading hid', async () => {
        const machine = deferred<Awaited<ReturnType<typeof readMachineAddonsAction>>>()
        vi.mocked(readMachineAddonsAction).mockReturnValueOnce(machine.promise)
        const store = await freshStore()
        const loading = store.getState().load(WORKSPACE)
        await vi.waitFor(() => expect(eventsOf(store.getState().addons)).toEqual([]))
        await store.getState().change(withEvent(LINKEDIN, ROW, 'message', true))
        machine.resolve(ok([MEETINGS]))
        await loading
        await vi.waitFor(() => expect(slugs(store.getState().addons)).toEqual([['linkedin', undefined], ['meetings', undefined]]))
        expect(readAddonsAction).toHaveBeenCalledTimes(2)
    })

    it('reads again after a refusal another change followed', async () => {
        const refused = deferred<Awaited<ReturnType<typeof saveAddonAction>>>()
        vi.mocked(saveAddonAction).mockReturnValueOnce(refused.promise)
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        const on = withEvent(LINKEDIN, ROW, 'message', true)
        const both = [store.getState().change(on), store.getState().change(withEvent(on, ROW, 'invitationReceived', true))]
        refused.resolve({ ok: false, error: 'no' } as never)
        await Promise.all(both)
        await vi.waitFor(() => expect(readAddonsAction).toHaveBeenCalledTimes(2))
        await vi.waitFor(() => expect(eventsOf(store.getState().addons)).toEqual([]))
    })

    it('saves two quick clicks one after the other', async () => {
        const first = deferred<Awaited<ReturnType<typeof saveAddonAction>>>()
        vi.mocked(saveAddonAction).mockReturnValueOnce(first.promise)
        const store = await freshStore()
        await store.getState().load(WORKSPACE)
        const on = withEvent(LINKEDIN, ROW, 'message', true)
        const both = [store.getState().change(on), store.getState().change(withEvent(on, ROW, 'message', false))]
        await vi.waitFor(() => expect(saveAddonAction).toHaveBeenCalledTimes(1))
        first.resolve(ok(null))
        await Promise.all(both)
        expect(vi.mocked(saveAddonAction).mock.calls.map(([save]) => (save as { events: string[] }).events)).toEqual([['message'], []])
        expect(eventsOf(store.getState().addons)).toEqual([])
    })
})
