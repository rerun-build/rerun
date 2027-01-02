import type { MacApp, ReceivedMessage, RemoteCapability, RemoteErrorCode, RemoteScreenEndReason } from '@rerun/contracts'

// What the main process and the computer's worker (a utilityProcess, `src/worker/`) tell each other.
// The worker holds the sockets, the commands and the jobs; the main process holds the tokens (in the
// system's keychain), the windows, the tray and the permissions of the system.

export type WorkerLink = { computerId: string; hubOrigin: string; token: string }

// The linked computers whose workspace may run sudo here, and until when (null: until turned off).
export type LentAdmin = Record<string, { until: string | null }>

// Whether a workspace may run sudo right now. `unchecked`: it was lent from another device, and the hub
// could not say it still is.
export type AdminCheck = { on: boolean; unchecked?: true }

// What the person set in the app. The worker applies it whatever the engine asks: a hub or an engine
// that went wrong cannot switch back on what was switched off here. `admin`: the workspaces Admin commands
// are lent to, each offered the `admin` capability; the others never are. `sudoPassword`: the one they
// lend, null when none is; handed only to a command that runs sudo. `adminSupported`: they can be switched
// on here at all, told to the engines with the facts. `macApps`: the apps
// of this Mac switched on, told to the engines with the `apps` capability.
export type WorkerLocalSettings = { paused: boolean; workDir: string; capabilities: RemoteCapability[]; adminSupported?: boolean; admin?: LentAdmin; sudoPassword?: string | null; macApps?: MacApp[] }

// The screen and the Mac apps are driven by the main process, which holds the windows and the
// system's permissions: the worker hands it each `screen.*` and `apps.*` request of an engine
// (`main.call`) and sends back its answer.
type MainCallError = { code: RemoteErrorCode; message: string }

export type MainToWorker =
    | { type: 'init'; dataDir: string; appVersion: string; ptyFolder: string | null; settings: WorkerLocalSettings; links: WorkerLink[] }
    | { type: 'links'; links: WorkerLink[] }
    | { type: 'settings'; settings: WorkerLocalSettings }
    | { type: 'main.answer'; id: string; result?: unknown; error?: MainCallError }
    | { type: 'screen.ended'; computerId: string; session: string; reason: RemoteScreenEndReason }
    | { type: 'message.received'; computerId: string; message: ReceivedMessage }
    | { type: 'shutdown' }

type WorkerLinkStatus = 'connecting' | 'online' | 'offline' | 'revoked'

export type WorkerLinkState = { computerId: string; status: WorkerLinkStatus; since: string; error?: string; retryAt?: string }

export type ActivityEntry = { at: string; computerId: string; author: string | null; kind: 'command' | 'job' | 'file' | 'screen' | 'mcp' | 'app' | 'terminal'; summary: string; outcome: 'ok' | 'failed' | 'refused' }

export type WorkerToMain =
    | { type: 'ready' }
    | { type: 'state'; links: WorkerLinkState[] }
    | { type: 'revoked'; computerId: string }
    | { type: 'activity'; entry: ActivityEntry }
    | { type: 'message.acknowledged'; computerId: string; messageId: string }
    | { type: 'busy'; runningJobs: number }
    | { type: 'main.call'; id: string; computerId: string; method: string; params: Record<string, unknown> }
