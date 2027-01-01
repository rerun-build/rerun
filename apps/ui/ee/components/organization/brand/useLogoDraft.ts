import { track } from '@rerun/analytics/client'
import { useEffect, useRef, useState } from 'react'

import { readIcon, type IconProblem } from '../input'
import { isWorn, logoColors } from './logo-colors'

const REFUSED_AS = { type: 'wrong_type', notSquare: 'not_square', tooSmall: 'too_small', tooLarge: 'too_large', unreadable: 'unreadable' } as const

export type LogoDraft = ReturnType<typeof useLogoDraft>

// The logo between two saves. `onColor` is handed the first colour of a new logo that the app can wear.
export function useLogoDraft(savedUrl: string | null, onColor: (color: string) => void) {
    // `removed`: the saved logo is taken away by the next save.
    const [change, setChange] = useState<{ file: File; url: string } | 'removed' | null>(null)
    const [problem, setProblem] = useState<IconProblem | null>(null)
    const [colors, setColors] = useState<string[]>([])
    // The last file handed over: an answer about an older one says nothing any more.
    const latest = useRef<File | null>(null)

    const picked = change !== 'removed' ? change : null
    const pickedUrl = picked?.url
    useEffect(() => () => void (pickedUrl && URL.revokeObjectURL(pickedUrl)), [pickedUrl])

    const pick = async (file: File) => {
        latest.current = file
        const refused = await readIcon(file)
        if (latest.current !== file) return
        setProblem(refused)
        if (refused) {
            const { kind, width, height } = refused
            return track('brand_upload_rejected', { slot: 'icon', reason: REFUSED_AS[kind], ...(kind === 'notSquare' || kind === 'tooSmall' ? { width, height } : {}) })
        }
        const url = URL.createObjectURL(file)
        setChange({ file, url })
        const read = await logoColors(url)
        if (latest.current !== file) return
        setColors(read)
        const worn = read.find(isWorn)
        if (worn) onColor(worn)
    }
    const start = (next: 'removed' | null) => {
        latest.current = null
        setChange(next)
        setProblem(null)
        setColors([])
    }

    return {
        url: change === 'removed' ? null : (picked?.url ?? savedUrl),
        // What a save writes: a file to host, or the saved one taken away.
        change: picked?.file ?? (change === 'removed' ? ('removed' as const) : null),
        problem,
        colors,
        pick,
        remove: () => start(savedUrl ? 'removed' : null),
        discard: () => start(null),
        // Once saved, the page keeps the colours it read.
        settle: () => setChange(null),
    }
}
