import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { vi } from 'vitest'

type FakeXvfb = EventEmitter & { stdio: unknown[]; kill: () => void; unref: () => void; killed: boolean }

const machine = vi.hoisted(() => ({ pins: new Map<string, string | null>(), xSockets: new Set<string>() }))

vi.mock('node:fs', async original => ({ ...(await original<typeof import('node:fs')>()), existsSync: (path: string) => machine.xSockets.has(path) }))
vi.mock('../agents/loader.js', () => ({
    readAgentConfig: async (id: string) => {
        if (!machine.pins.has(id)) throw new Error(`no config for ${id}`)
        return { pinnedDisplay: machine.pins.get(id) }
    },
}))

const xvfb = vi.hoisted(() => ({ spawns: [] as Array<{ command: string; args: string[] }>, children: [] as unknown[], next: null as ((child: FakeXvfb) => void) | null }))

vi.mock('node:child_process', () => ({
    spawn: (command: string, args: string[]) => {
        xvfb.spawns.push({ command, args })
        const child = Object.assign(new EventEmitter(), { stdio: [null, null, null, new PassThrough()], killed: false, unref: () => {} }) as FakeXvfb
        child.kill = () => {
            child.killed = true
        }
        xvfb.children.push(child)
        queueMicrotask(() => xvfb.next?.(child as never))
        return child
    },
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')

async function freshModule() {
    vi.resetModules()
    return import('./virtual-display.js')
}

function announce(child: FakeXvfb, display: number) {
    ;(child.stdio[3] as PassThrough).write(`${display}\n`)
}

beforeEach(() => {
    machine.pins.clear()
    machine.xSockets.clear()
    xvfb.spawns.length = 0
    xvfb.children.length = 0
    xvfb.next = child => announce(child, 42)
    vi.stubEnv('DISPLAY', '')
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

describe('holdDisplay', () => {
    it('uses the display the engine already has, for every agent', async () => {
        vi.stubEnv('DISPLAY', ':0')
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBe(':0')
        expect((await holdDisplay('a2')).display).toBe(':0')
        expect(xvfb.spawns).toEqual([])
    })

    it('starts no Xvfb outside Linux', async () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBeNull()
        expect(xvfb.spawns).toEqual([])
    })

    it('starts one Xvfb per agent, reads the display it picked, and reuses it for that agent', async () => {
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBe(':42')
        expect((await holdDisplay('a1')).display).toBe(':42')
        expect(xvfb.spawns).toEqual([{ command: 'Xvfb', args: ['-displayfd', '3', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'] }])
    })

    it('gives two agents two displays', async () => {
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBe(':42')
        xvfb.next = child => announce(child, 43)
        expect((await holdDisplay('a2')).display).toBe(':43')
        expect(xvfb.spawns).toHaveLength(2)
    })

    it('resolves to no display when Xvfb is not installed', async () => {
        xvfb.next = child => child.emit('error', Object.assign(new Error('spawn Xvfb ENOENT'), { code: 'ENOENT' }))
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBeNull()
    })

    it('starts a new Xvfb once the previous one died', async () => {
        const { holdDisplay } = await freshModule()
        expect((await holdDisplay('a1')).display).toBe(':42')
        ;(xvfb.children[0] as FakeXvfb).emit('exit', 1)
        xvfb.next = child => announce(child, 43)
        expect((await holdDisplay('a1')).display).toBe(':43')
        expect(xvfb.spawns).toHaveLength(2)
    })

    it('stops the Xvfb of an agent a minute after its last hold was released, and leaves the others up', async () => {
        vi.useFakeTimers()
        const { holdDisplay } = await freshModule()
        const first = await holdDisplay('a1')
        const second = await holdDisplay('a1')
        xvfb.next = child => announce(child, 43)
        await holdDisplay('a2')
        const [own, other] = xvfb.children as FakeXvfb[]

        first.release()
        first.release()
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        expect(own!.killed).toBe(false)

        second.release()
        await vi.advanceTimersByTimeAsync(59_000)
        expect(own!.killed).toBe(false)
        await vi.advanceTimersByTimeAsync(1_000)
        expect(own!.killed).toBe(true)
        expect(other!.killed).toBe(false)
    })

    it('keeps the Xvfb when it is held again before the minute is over', async () => {
        vi.useFakeTimers()
        const { holdDisplay } = await freshModule()
        ;(await holdDisplay('a1')).release()
        await vi.advanceTimersByTimeAsync(30_000)
        await holdDisplay('a1')
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        expect((xvfb.children[0] as FakeXvfb).killed).toBe(false)
        expect(xvfb.spawns).toHaveLength(1)
    })

    it('gives up and kills an Xvfb that never announces its display', async () => {
        vi.useFakeTimers()
        xvfb.next = null
        const { holdDisplay } = await freshModule()
        const pending = holdDisplay('a1')
        await vi.advanceTimersByTimeAsync(5_000)
        const child = xvfb.children[0] as FakeXvfb
        expect(child.killed).toBe(true)
        child.emit('exit', null)
        expect((await pending).display).toBeNull()
    })

    describe('for an agent pinned to a display', () => {
        it('draws on the X server already serving it, whatever the engine DISPLAY, and never stops it', async () => {
            vi.useFakeTimers()
            vi.stubEnv('DISPLAY', ':5')
            machine.pins.set('a1', ':0')
            machine.xSockets.add('/tmp/.X11-unix/X0')
            const { holdDisplay } = await freshModule()
            const hold = await holdDisplay('a1')
            expect(hold).toMatchObject({ display: ':0', startedByEngine: false })
            hold.release()
            await vi.advanceTimersByTimeAsync(5 * 60_000)
            expect(xvfb.spawns).toEqual([])
        })

        it('starts an Xvfb on that very number when nothing serves it', async () => {
            machine.pins.set('a1', ':7')
            xvfb.next = child => announce(child, 7)
            const { holdDisplay } = await freshModule()
            expect(await holdDisplay('a1')).toMatchObject({ display: ':7', startedByEngine: true })
            expect(xvfb.spawns).toEqual([{ command: 'Xvfb', args: [':7', '-displayfd', '3', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'] }])
        })

        it('shares one Xvfb between the agents pinned to the same number', async () => {
            machine.pins.set('a1', ':7')
            machine.pins.set('a2', ':7')
            xvfb.next = child => announce(child, 7)
            const { holdDisplay } = await freshModule()
            expect((await holdDisplay('a1')).display).toBe(':7')
            expect((await holdDisplay('a2')).display).toBe(':7')
            expect(xvfb.spawns).toHaveLength(1)
        })

        it('stops the Xvfb it started a minute after the last pinned agent released it, though its socket is up', async () => {
            vi.useFakeTimers()
            machine.pins.set('a1', ':7')
            machine.pins.set('a2', ':7')
            xvfb.next = child => {
                machine.xSockets.add('/tmp/.X11-unix/X7')
                announce(child, 7)
            }
            const { holdDisplay } = await freshModule()
            const first = await holdDisplay('a1')
            const second = await holdDisplay('a2')
            first.release()
            await vi.advanceTimersByTimeAsync(60_000)
            expect((xvfb.children[0] as FakeXvfb).killed).toBe(false)
            second.release()
            await vi.advanceTimersByTimeAsync(60_000)
            expect((xvfb.children[0] as FakeXvfb).killed).toBe(true)
        })

        it('leaves the other agents on the engine DISPLAY, or on an Xvfb of their own', async () => {
            machine.pins.set('pinned', ':0')
            machine.pins.set('free', null)
            machine.xSockets.add('/tmp/.X11-unix/X0')
            const { holdDisplay } = await freshModule()
            expect((await holdDisplay('pinned')).display).toBe(':0')
            expect((await holdDisplay('free')).display).toBe(':42')
            expect(xvfb.spawns[0]!.args[0]).toBe('-displayfd')
        })

        it('never takes the screen Xvfb handed another agent, which would show its windows and stop under it', async () => {
            machine.pins.set('free', null)
            machine.pins.set('pinned', ':42')
            xvfb.next = child => {
                machine.xSockets.add('/tmp/.X11-unix/X42')
                announce(child, 42)
            }
            const { holdDisplay } = await freshModule()
            expect((await holdDisplay('free')).display).toBe(':42')
            expect(await holdDisplay('pinned')).toMatchObject({ display: null, startedByEngine: false })
            expect(xvfb.spawns).toHaveLength(1)
        })

        it('reads an agent whose config cannot be read as not pinned', async () => {
            vi.stubEnv('DISPLAY', ':5')
            const { holdDisplay } = await freshModule()
            expect((await holdDisplay('unknown')).display).toBe(':5')
        })
    })
})
