'use client'

import { useState } from 'react'

/**
 * Which way a row of tabs moved to reach the one on screen: 1 toward its end, -1 toward its start, 0
 * while the first tab shown has not changed. A tab closed under the screen counts as a step back.
 * In reading order: a right-to-left locale flips it where it is drawn.
 */
export function useTabTravel(tabs: readonly { uid: string }[], activeIndex: number) {
    const activeUid = tabs[activeIndex]?.uid
    const [shownUid, setShownUid] = useState(activeUid)
    const [travel, setTravel] = useState(0)
    if (activeUid !== shownUid) {
        const from = tabs.findIndex(tab => tab.uid === shownUid)
        setTravel(from < 0 ? -1 : Math.sign(activeIndex - from))
        setShownUid(activeUid)
    }
    return travel
}
