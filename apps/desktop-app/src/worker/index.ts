import { randomBytes } from 'node:crypto'
import type { MainToWorker, WorkerToMain } from '../shared/remote-worker'
import { ComputerWorker } from './computer-worker'
import { RemoteFailure } from './failure'

// The entry of the utilityProcess the main process forks for the linked computers. It speaks to the
// main process only, through `process.parentPort`; everything it does lives in ComputerWorker.

type ParentPort = { on: (event: 'message', listener: (event: { data: MainToWorker }) => void) => void; postMessage: (message: WorkerToMain) => void }

const port = (process as unknown as { parentPort?: ParentPort }).parentPort
if (!port) throw new Error('The computer worker runs as an Electron utilityProcess only')

let worker: ComputerWorker | null = null

// A screen request waits for the main process at most this long: a capture and an action take a second.
const SCREEN_CALL_TIMEOUT_MS = 45_000
const screenCalls = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>()

function callScreen(computerId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = randomBytes(8).toString('hex')
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            screenCalls.delete(id)
            reject(new RemoteFailure('timeout', 'The screen did not answer in time.'))
        }, SCREEN_CALL_TIMEOUT_MS)
        screenCalls.set(id, { resolve, reject, timer })
        port!.postMessage({ type: 'screen.call', id, computerId, method, params })
    })
}

port.on('message', ({ data }) => {
    if (data.type === 'init') {
        worker?.shutdown()
        worker = new ComputerWorker({ dataDir: data.dataDir, appVersion: data.appVersion, settings: data.settings, send: message => port.postMessage(message), callScreen })
        worker.setLinks(data.links)
        return
    }
    if (data.type === 'links') return worker?.setLinks(data.links)
    if (data.type === 'settings') return worker?.setSettings(data.settings)
    if (data.type === 'screen.ended') return worker?.screenEnded(data.computerId, data.session, data.reason)
    if (data.type === 'screen.answer') {
        const call = screenCalls.get(data.id)
        if (!call) return
        screenCalls.delete(data.id)
        clearTimeout(call.timer)
        if (data.error) call.reject(new RemoteFailure(data.error.code, data.error.message))
        else call.resolve(data.result)
        return
    }
    if (data.type === 'shutdown') {
        worker?.shutdown()
        process.exit(0)
    }
})

port.postMessage({ type: 'ready' })
