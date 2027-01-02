// The screen the computer tests drive: what the mocked desktop records, and the factories of its `vi.mock`.
// `vi.mock` stays in each test file, where it is hoisted; this module imports none of what it mocks.

export function createComputerState() {
    return {
        available: true,
        calls: [] as Array<[string, ...unknown[]]>,
        captures: 0,
        view: () => Buffer.alloc(400),
        failure: null as Error | null,
        failAfterCalls: null as number | null,
        onCall: null as ((name: string) => unknown) | null,
        screenHolds: 0,
        browserHolds: 0,
        openBrowser: false,
        openBrowserHolds: 0,
        browserUrls: [] as Array<string | undefined>,
        apps: [] as string[],
        sleeps: [] as number[],
        driving: false,
        drivingAfterTyped: null as number | null,
        drivingForPolls: 0,
        parkLongSleeps: false,
        browserGate: null as Promise<void> | null,
        captureGate: null as Promise<void> | null,
        vaultEnv: {} as Record<string, string>,
        vaultItems: [] as Array<{ id: string; config: Record<string, unknown>; env: Record<string, string> }>,
    }
}

export type ComputerState = ReturnType<typeof createComputerState>

export function resetComputerState(state: ComputerState): void {
    state.available = true
    state.calls.length = 0
    state.captures = 0
    state.view = () => Buffer.alloc(400)
    state.failure = null
    state.failAfterCalls = null
    state.onCall = null
    state.browserUrls.length = 0
    state.apps.length = 0
    state.sleeps.length = 0
    state.driving = false
    state.drivingAfterTyped = null
    state.drivingForPolls = 0
    state.openBrowser = false
    state.parkLongSleeps = false
    state.browserGate = null
    state.captureGate = null
    state.vaultEnv = {}
    state.vaultItems = []
}

export const vaultRuntimeMock = (state: ComputerState) => ({
    vaultEnvFor: () => state.vaultEnv,
    attachedVaultItems: () => state.vaultItems,
})

export const portalLogin = (password: string) => ({ id: 'portal', config: { name: 'Portal', label: 'scout@acme.test', login: { site: 'portal.test', passwordVar: 'LOGIN_PORTAL_TEST_PASSWORD' } }, env: { LOGIN_PORTAL_TEST_PASSWORD: password } })

export const timersMock = (state: ComputerState) => ({
    setTimeout: async (ms: number, _value: unknown, options?: { signal?: AbortSignal }) => {
        state.sleeps.push(ms)
        if (state.parkLongSleeps && ms >= 60_000) {
            await new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
        }
        await Promise.resolve()
        if (options?.signal?.aborted) throw new Error('aborted')
    },
})

export function controlMock(state: ComputerState) {
    class ControlRefusal extends Error {}
    const record =
        (name: string) =>
        async (_control: unknown, ...args: unknown[]) => {
            if (state.failure) throw state.failure
            if (state.failAfterCalls !== null && state.calls.length >= state.failAfterCalls) throw new Error('xdotool is gone')
            state.calls.push([name, ...args])
            state.onCall?.(name)
        }
    return {
        ControlRefusal,
        controlScreen: async (agentId: string, signal?: AbortSignal) => ({ agentId, signal }),
        captureScreen: async () => {
            const image = Buffer.from(`shot-${++state.captures}`)
            await state.captureGate
            return { image, mediaType: 'image/jpeg', width: 1280, height: 720, view: state.view() }
        },
        click: record('click'),
        drag: record('drag'),
        movePointer: record('move'),
        pressKeys: record('key'),
        scroll: record('scroll'),
        typeText: record('type'),
    }
}

export const sessionMock = (state: ComputerState) => ({
    computerAvailable: () => state.available,
    humanDriving: () => state.driving || state.sleeps.filter(ms => ms === 500).length < state.drivingForPolls || (state.drivingAfterTyped !== null && state.calls.filter(([name]) => name === 'type').length >= state.drivingAfterTyped),
    holdDesktop: () => {
        state.screenHolds++
        return () => {
            state.screenHolds--
        }
    },
})

export const takeoverMock = (state: ComputerState) => ({
    holdOpenBrowser: () => {
        if (!state.openBrowser) return () => {}
        state.openBrowserHolds++
        return () => {
            state.openBrowserHolds--
        }
    },
    holdBrowser: async (_agentId: string, url?: string) => {
        state.browserHolds++
        state.browserUrls.push(url)
        await state.browserGate
        return () => {
            state.browserHolds--
        }
    },
})

export const appsMock = (state: ComputerState) => ({
    openDesktopApp: async (_agentId: string, app: string) => {
        state.apps.push(app)
    },
})
