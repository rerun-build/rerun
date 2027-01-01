import { reportBestEffortFailure } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'

// SecureStore refuses anything over 2048 bytes, and a Supabase session carrying a JWT with a few
// claims goes past that as soon as the account has any metadata. Silently failing to persist it
// signs the user out on every cold start, so values are split across numbered chunks.
const CHUNK_SIZE = 1800
// The session stays on this phone: never in an iCloud backup, never restored onto another device.
// Readable once the phone was unlocked after booting: a push wakes the app while it is locked.
export const KEYCHAIN = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

// A value is written beside the one it replaces, in the other slot, then the pointer kept under the key
// itself moves to it in a single write: the app may be closed at any moment, and one of the two is
// always whole (RER-2106). The first slot is the only one older builds know, pointer included.
type Slot = '' | 'b'
type Pointer = { slot: Slot; count: number }

const FIRST_SLOT: Slot = ''
const otherSlot = (slot: Slot): Slot => (slot === '' ? 'b' : '')

function chunkKey(key: string, slot: Slot, index: number): string {
    return slot === '' ? `${key}.${index}` : `${key}.${slot}.${index}`
}

async function readPointer(key: string): Promise<Pointer | null> {
    const match = /^(b?)([1-9]\d*)$/.exec((await SecureStore.getItemAsync(key)) ?? '')
    return match ? { slot: match[1] as Slot, count: Number(match[2]) } : null
}

// From the last chunk down: stopped halfway, what is left still starts at 0 and is found again.
async function clearSlot(key: string, slot: Slot, known = 0): Promise<void> {
    let length = known
    while ((await SecureStore.getItemAsync(chunkKey(key, slot, length))) !== null) length++
    for (let index = length - 1; index >= 0; index--) await SecureStore.deleteItemAsync(chunkKey(key, slot, index))
}

// What no pointer leads to any more is cleared again by the next write: a failure here loses nothing.
async function discardSlot(key: string, slot: Slot, known?: number): Promise<void> {
    await clearSlot(key, slot, known).catch(error => reportBestEffortFailure(error, 'mobile.secureStorage.discard'))
}

// One at a time: a read never lands between the two halves of a write.
let lastTurn: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = lastTurn.then(work)
    lastTurn = turn.catch(() => {})
    return turn
}

export const secureStorage = {
    getItem: (key: string): Promise<string | null> =>
        inTurn(async () => {
            const pointer = await readPointer(key)
            if (!pointer) return null

            const chunks = await Promise.all(Array.from({ length: pointer.count }, (_, index) => SecureStore.getItemAsync(chunkKey(key, pointer.slot, index))))
            // A missing chunk means an older build was stopped while writing. Half a session is worse than
            // none: it would be handed to supabase-js as a malformed token rather than read as signed out.
            return chunks.some(chunk => chunk === null) ? null : chunks.join('')
        }),

    setItem: (key: string, value: string): Promise<void> =>
        inTurn(async () => {
            const chunks = value.match(new RegExp(`.{1,${CHUNK_SIZE}}`, 'g')) ?? ['']
            const current = await readPointer(key)
            const slot = current ? otherSlot(current.slot) : FIRST_SLOT
            await clearSlot(key, slot)
            for (const [index, chunk] of chunks.entries()) await SecureStore.setItemAsync(chunkKey(key, slot, index), chunk, KEYCHAIN)
            await SecureStore.setItemAsync(key, `${slot}${chunks.length}`, KEYCHAIN)
            if (current) await discardSlot(key, current.slot, current.count)
        }),

    removeItem: (key: string): Promise<void> =>
        inTurn(async () => {
            const current = await readPointer(key)
            await SecureStore.deleteItemAsync(key)
            for (const slot of [FIRST_SLOT, otherSlot(FIRST_SLOT)]) await discardSlot(key, slot, current?.slot === slot ? current.count : 0)
        }),
}
