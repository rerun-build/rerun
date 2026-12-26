import type { ConversationDecision } from '@rerun/contracts'
import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'

import type { Caller } from '@/api/client'
import { fetchConversationDecision } from '@/api/inbox'
import type { HomeCoworker } from '@/components/home/board'
import type { InboxRowItem } from '@/components/inbox/inbox'
import { currentBrandName, currentLocale, translatorFor } from '@/i18n/translator'
import type { FaceLook } from '@/widgets/crew-props'

import { readChiefExchange } from './chief-exchange'
import { watchSignOuts } from './sign-out'
import { sendWatchSnapshot, watchInstalled } from './watch-link'
import { watchFaceFileName, watchFaceFilePrefix, watchRows, watchSnapshotOf, type WatchFaceState } from './watch-props'

// The faces drawn for the watch, kept on the phone: each one is sent once, the watch keeps them.
const watchFacesDirectory = () => {
    const directory = new Directory(Paths.document, 'watch-faces')
    if (!directory.exists) directory.create({ intermediates: true })
    return directory
}

export type WatchFace = { id: string; state: WatchFaceState; look: FaceLook; file: File }

// The decision each row asks for is read once per request: the same conversation asking again is read again.
const DECIDES: ReadonlySet<string> = new Set(['awaiting_question', 'awaiting_approval'])
const decisionsRead = new Map<string, ConversationDecision>()
const versionOf = (item: InboxRowItem) => `${item.sessionId}@${item.status}@${item.updatedAt}`

async function decisionsOf(caller: Caller, items: readonly InboxRowItem[]): Promise<Map<string, ConversationDecision>> {
    const rows = watchRows(items).filter(item => DECIDES.has(item.status) && item.count === 1)
    await Promise.all(
        rows
            .filter(item => !decisionsRead.has(versionOf(item)))
            .map(item =>
                fetchConversationDecision(caller, item.sessionId)
                    .then(decision => void decisionsRead.set(versionOf(item), decision))
                    .catch(error => console.warn('[watch] a decision was not read', error))
            )
    )
    const kept = new Set(rows.map(versionOf))
    for (const version of decisionsRead.keys()) if (!kept.has(version)) decisionsRead.delete(version)
    return new Map(rows.flatMap(item => (decisionsRead.has(versionOf(item)) ? [[item.sessionId, decisionsRead.get(versionOf(item))!] as const] : [])))
}

type PushInput = { caller: Caller; items: readonly InboxRowItem[]; coworkers: readonly HomeCoworker[]; foremanName: string | null }

// Raised by every send: a send that read its decisions while a newer one started, or the person signed out,
// sends nothing.
let sends = 0

// Sends the watch what the Home shows, with the faces already drawn, and says which faces are still to
// draw. Nothing happens without a paired watch that has the app.
export async function pushWatchSnapshot({ caller, items, coworkers, foremanName }: PushInput): Promise<WatchFace[]> {
    if (Platform.OS !== 'ios' || !watchInstalled()) return []
    const mine = ++sends
    const signOutsBefore = watchSignOuts()
    const decisions = await decisionsOf(caller, items)
    if (mine !== sends || signOutsBefore !== watchSignOuts()) return []
    const directory = watchFacesDirectory()
    const looks = new Map(coworkers.map(coworker => [coworker.id, coworker.look]))
    const missing = new Map<string, WatchFace>()
    const paths: Record<string, string> = {}
    const faceOf = (id: string, state: WatchFaceState) => {
        const look = looks.get(id)
        const file = new File(directory, watchFaceFileName(id, state, look))
        if (!file.exists) {
            missing.set(file.name, { id, state, look, file })
            return ''
        }
        paths[file.name] = decodeURI(file.uri.replace(/^file:\/\//, ''))
        return file.name
    }
    const snapshot = watchSnapshotOf({ items, decisions, coworkers, t: translatorFor('mobileHome'), locale: currentLocale(), brandName: currentBrandName(), foremanName, chief: readChiefExchange(caller.workspaceId), workspaceId: caller.workspaceId, faceOf })
    sendWatchSnapshot(snapshot, paths)
    return [...missing.values()]
}

// The faces of the looks this coworker wore before, in this state: the one just saved replaces them.
export function deleteFormerWatchFaces({ id, state, file }: WatchFace) {
    try {
        for (const entry of watchFacesDirectory().list()) {
            if (entry instanceof File && entry.name !== file.name && entry.name.startsWith(watchFaceFilePrefix(id, state))) entry.delete()
        }
    } catch (error) {
        console.warn('[watch] former faces were not deleted', error)
    }
}
