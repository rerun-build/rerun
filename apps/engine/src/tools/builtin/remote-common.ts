import { computerHandleOf, type RemoteComputerView } from '@rerun/contracts'
import { RemoteCallError } from '../../remote/connection.js'
import { listComputerViews } from '../../remote/registry.js'
import { productName } from '../../brand/brand.js'

// What every tool of a linked computer says the same way: which computer, whether it can answer,
// and what went wrong on its side.

export async function findComputer(handle: string): Promise<{ view: RemoteComputerView | null; known: RemoteComputerView[] }> {
    const known = await listComputerViews()
    const wanted = computerHandleOf(handle)
    const view = known.find(computer => computer.handle === wanted) ?? known.find(computer => computer.name.toLowerCase() === handle.trim().toLowerCase()) ?? null
    return { view, known }
}

// Where the owner of a computer sets what it lends: a page the desktop app shows only on that computer.
export const thisComputerPage = () => `the ${productName()} desktop app (My account › This computer)`

export const unknownComputer = (handle: string, known: RemoteComputerView[]) =>
    known.length === 0 ? `No computer is linked to this workspace. A person links one from ${thisComputerPage()}.` : `No computer is called ${handle}. The linked ones: ${known.map(computer => `#${computer.handle}`).join(', ')}.`

// The refusal `asleep` of the screen: the computer itself is on (it answered), only its display went
// dark. Said so, or a person away from it reads "asleep" as the computer asleep (RER-1133).
export const displayOff = (name: string) => `The display of ${name} is off: the computer is on, its screen went dark. Someone at it moves the mouse or presses a key`

export function unavailable(view: RemoteComputerView): string | null {
    if (!view.online) return `#${view.handle} is offline${view.lastSeenAt ? ` (last seen ${view.lastSeenAt})` : ''}: the ${productName()} app is not running on it, or it is asleep. Nothing was run. Tell the user; do not retry in a loop.`
    if (view.paused) return `#${view.handle} is paused by its owner. Nothing was run. Tell the user; it runs again once they resume it from the app.`
    return null
}

export function callFailure(view: RemoteComputerView, err: unknown): string {
    if (!(err instanceof RemoteCallError)) throw err
    const name = `#${view.handle}`
    switch (err.code) {
        case 'disconnected':
            return `${name} went offline before it answered. The command may or may not have run: check before running it again.`
        case 'paused':
            return `${name} was paused by its owner: ${err.message}`
        case 'capability_off':
            return `${name} does not offer this: ${err.message}`
        case 'timeout':
            return `${name} did not answer in time. The command may still be running there.`
        case 'cancelled':
            return `The command on ${name} was stopped.`
        case 'not_found':
            return err.message
        default:
            return `${name} refused or failed: ${err.message}`
    }
}

