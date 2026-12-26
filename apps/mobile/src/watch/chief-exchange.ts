import { Directory, File, Paths } from 'expo-file-system'

import { NO_CHIEF_EXCHANGE, type WatchChief } from './watch-link'

const EXCHANGE_PREFIX = 'watch-chief-'

// One per workspace: another workspace's Chief of Staff never heard it.
const exchangeFile = (workspaceId: number) => new File(Paths.document, `${EXCHANGE_PREFIX}${workspaceId}.json`)

// The last exchange with the Chief of Staff from the watch, kept for the crews sent after it.
export function readChiefExchange(workspaceId: number): WatchChief {
    try {
        const file = exchangeFile(workspaceId)
        if (!file.exists) return NO_CHIEF_EXCHANGE
        const { said, reply } = JSON.parse(file.textSync()) as Partial<WatchChief>
        return { said: typeof said === 'string' ? said : null, reply: typeof reply === 'string' ? reply : null }
    } catch {
        return NO_CHIEF_EXCHANGE
    }
}

export function keepChiefExchange(workspaceId: number, exchange: WatchChief): void {
    try {
        exchangeFile(workspaceId).write(JSON.stringify(exchange))
    } catch (error) {
        console.warn('[watch] the exchange was not kept', error)
    }
}

// Nobody is signed in any more: the next account's watch starts with nothing said.
export function forgetChiefExchanges(): void {
    try {
        for (const entry of new Directory(Paths.document).list()) {
            if (entry instanceof File && entry.name.startsWith(EXCHANGE_PREFIX)) entry.delete()
        }
    } catch (error) {
        console.warn('[watch] the exchanges were not forgotten', error)
    }
}
