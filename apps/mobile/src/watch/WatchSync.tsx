import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'

import { useCaller } from '@/auth/useCaller'
import { FrontBuddy } from '@/components/buddy/FrontBuddy'
import type { HomeCoworker } from '@/components/home/board'
import { useInbox } from '@/data/InboxProvider'
import { useForemanName } from '@/data/useForemanName'
import { FacePicture, useFaceDrawable } from '@/widgets/FacePicture'

import { deleteFormerWatchFaces, pushWatchSnapshot, type WatchFace } from './sync'
import { useWatchInstalled } from './watch-link'
import { WATCH_FACE_SIZE } from './watch-props'

// The watch shows what the Home shows: each time its coworkers or « Needs you » change, the watch gets the
// same crew, then again as each face it lacks is drawn. Mounted with the Home, beside the widgets' sync,
// and only while a paired watch has the app.
export function WatchSync({ coworkers }: { coworkers: HomeCoworker[] }) {
    return useWatchInstalled() ? <WatchCrewSync coworkers={coworkers} /> : null
}

function WatchCrewSync({ coworkers }: { coworkers: HomeCoworker[] }) {
    const caller = useCaller()
    const inbox = useInbox()
    const foremanName = useForemanName()
    const drawable = useFaceDrawable()
    const [missing, setMissing] = useState<WatchFace[]>([])
    // A face that could not be saved is not drawn again until the next launch: the watch goes without it.
    const [tried, setTried] = useState<ReadonlySet<string>>(() => new Set())
    const items = inbox.state === 'ready' ? inbox.items : null

    useEffect(() => {
        if (!caller || !items) return
        let cancelled = false
        pushWatchSnapshot({ caller, items, coworkers, foremanName })
            .then(faces => !cancelled && setMissing(faces))
            .catch(error => console.warn('[watch] the crew was not sent', error))
        return () => {
            cancelled = true
        }
    }, [caller, items, coworkers, foremanName, tried])

    const drawn = useCallback((uri: string) => setTried(current => new Set(current).add(uri)), [])
    const next = missing.find(face => !tried.has(face.file.uri) && drawable(face.look))
    if (!next) return null
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: -WATCH_FACE_SIZE * 4, top: 0, width: WATCH_FACE_SIZE, height: WATCH_FACE_SIZE }}>
            <FacePicture key={next.file.uri} file={next.file} size={WATCH_FACE_SIZE} onSaved={() => deleteFormerWatchFaces(next)} onDone={drawn}>
                {svgRef => <FrontBuddy agentId={next.id} mood={next.state} size={WATCH_FACE_SIZE} animated={false} svgRef={svgRef} />}
            </FacePicture>
        </View>
    )
}
