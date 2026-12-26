import { forgetChiefExchanges } from './chief-exchange'
import { sendEmptyWatchSnapshot } from './watch-link'

// Apart from the crew's sync, which reads the account: the sign-out that calls it is the account's.
let signOuts = 0
export const watchSignOuts = () => signOuts

// Nobody is signed in any more: the watch stops showing the crew of whoever was, and what they said.
export function clearWatch(): void {
    signOuts += 1
    forgetChiefExchanges()
    sendEmptyWatchSnapshot()
}
