import type { RemoteCapability, RemoteErrorCode, RemoteScreenEndReason } from '@rerun/contracts'

// What the main process and the computer's worker (a utilityProcess, `src/worker/`) tell each other.
// The worker holds the sockets, the commands and the jobs; the main process holds the tokens (in the
// system's keychain), the windows, the tray and the permissions of the system.

export type WorkerLink = { computerId: string; hubOrigin: string; token: string }

// What the person set in the app. The worker applies it whatever the engine asks: a hub or an engine
// that went wrong cannot switch back on what was switched off here. `sudoPassword`: the one Admin
// commands lend, null when they are off; handed only to a command that runs sudo.
export type WorkerLocalSettings = { paused: boolean; workDir: string; capabilities: RemoteCapability[]; sudoPassword?: string | null }

// The screen is driven by the main process, which holds the windows and the system's permissions: the
// worker hands it each `screen.*` request of an engine (`screen.call`) and sends back its answer.
export type ScreenCallError = { code: RemoteErrorCode; message: string }

export type MainToWorker =
    | { type: 'init'; dataDir: string; appVersion: string; settings: WorkerLocalSettings; links: WorkerLink[] }
    | { type: 'links'; links: WorkerLink[] }
    | { type: 'settings'; settings: WorkerLocalSettings }
    | { type: 'screen.answer'; id: string; result?: unknown; error?: ScreenCallError }
    | { type: 'screen.ended'; computerId: string; session: string; reason: RemoteScreenEndReason }
    | { type: 'shutdown' }

export type WorkerLinkStatus = 'connecting' | 'online' | 'offline' | 'revoked'

export type WorkerLinkState = { computerId: string; status: WorkerLinkStatus; since: string; error?: string; retryAt?: string }

export type ActivityEntry = { at: string; computerId: string; author: string | null; kind: 'command' | 'job' | 'file' | 'screen' | 'mcp'; summary: string; outcome: 'ok' | 'failed' | 'refused' }

export type WorkerToMain =
    | { type: 'ready' }
    | { type: 'state'; links: WorkerLinkState[] }
    | { type: 'revoked'; computerId: string }
    | { type: 'activity'; entry: ActivityEntry }
    | { type: 'busy'; runningJobs: number }
    | { type: 'screen.call'; id: string; computerId: string; method: string; params: Record<string, unknown> }
