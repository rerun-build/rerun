import { router } from 'expo-router'
import { useEffect, useState } from 'react'

import { WhatsNewCarousel } from '@/components/changelog/WhatsNewCarousel'
import { useWhatsNew } from '@/data/useWhatsNew'

// The What's new sheet. However it closes (Skip, the arrow, swiped down), what it showed is read.
export default function WhatsNewSheet() {
    const { unread, markRead } = useWhatsNew()
    const [shown] = useState(unread)

    useEffect(() => () => markRead(shown), [markRead, shown])

    useEffect(() => {
        if (shown.length === 0 && router.canGoBack()) router.back()
    }, [shown])

    if (shown.length === 0) return null
    return <WhatsNewCarousel entries={shown} onDone={() => router.back()} />
}
