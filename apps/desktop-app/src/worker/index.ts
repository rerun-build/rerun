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

// A request waits for the main process at most this long: a capture and an action take a second, a
// script driving Mail or Notes a few.
const MAIN_CALL_TIMEOUT_MS = 45_000
const LATE_ANSWER: Record<string, string> = { apps: 'The app did not answer in time.', screen: 'The screen did not answer in time.' }
const mainCalls = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }>()

function callMain(computerId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = randomBytes(8).toString('hex')
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            mainCalls.delete(id)
            reject(new RemoteFailure('timeout', LATE_ANSWER[method.split('.')[0]!] ?? 'This computer did not answer in time.'))
        }, MAIN_CALL_TIMEOUT_MS)
        mainCalls.set(id, { resolve, reject, timer })
        port!.postMessage({ type: 'main.call', id, computerId, method, params })
    })
}

port.on('message', ({ data }) => {
    if (data.type === 'init') {
        worker?.shutdown()
        worker = new ComputerWorker({ dataDir: data.dataDir, appVersion: data.appVersion, ptyFolder: data.ptyFolder, settings: data.settings, send: message => port.postMessage(message), callMain })
        worker.setLinks(data.links)
        return
    }
    if (data.type === 'links') return worker?.setLinks(data.links)
    if (data.type === 'settings') return worker?.setSettings(data.settings)
    if (data.type === 'screen.ended') return worker?.screenEnded(data.computerId, data.session, data.reason)
    if (data.type === 'message.received') return worker?.messageReceived(data.computerId, data.message)
    if (data.type === 'main.answer') {
        const call = mainCalls.get(data.id)
        if (!call) return
        mainCalls.delete(data.id)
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
