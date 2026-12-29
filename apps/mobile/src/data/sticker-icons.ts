import { useEffect } from 'react'
import { AppState } from 'react-native'

import type { Caller } from '@/api/client'
import { fetchStickerIcon } from '@/api/sticker-icons'
import { moduleStore } from '@/lib/module-store'

// The SVG of each sticker icon the hub answered this launch, shared by every buddy that wears it.
// null: the pack has no icon of that name. A name whose read failed is in neither, so it is
// asked again.
const answered = moduleStore<ReadonlyMap<string, string | null>>(() => new Map())
const asking = new Set<string>()

function ask(names: readonly string[], caller: Caller) {
    for (const name of names) {
        if (answered.get().has(name) || asking.has(name)) continue
        asking.add(name)
        fetchStickerIcon(caller, name)
            .then(svg => answered.set(new Map(answered.get()).set(name, svg)))
            .catch(() => {})
            .finally(() => asking.delete(name))
    }
}

// The icons the hub answered this launch, a new map each time one more arrives.
export const useAnsweredStickerIcons = answered.useValue

// Asks the hub for the icons named. A name still without an answer is asked again when the app comes
// back to the foreground, when the token changes and when `hubAnswers` does: the hub answers again
// after a read that failed.
export function useStickerIcons(names: readonly string[], caller: Caller | null, hubAnswers: boolean): ReadonlyMap<string, string | null> {
    const wanted = names.join(' ')
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId
    useEffect(() => {
        if (!wanted || !accessToken || workspaceId === undefined) return
        const askAgain = () => ask(wanted.split(' '), { accessToken, workspaceId })
        askAgain()
        const foreground = AppState.addEventListener('change', state => {
            if (state === 'active') askAgain()
        })
        return () => foreground.remove()
    }, [wanted, accessToken, workspaceId, hubAnswers])
    return useAnsweredStickerIcons()
}
