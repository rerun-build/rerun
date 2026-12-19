import { router, usePathname } from 'expo-router'
import { useEffect, useRef } from 'react'

import { useWhatsNew } from '@/data/useWhatsNew'
import { quietScreen } from '@/lib/quiet-screen'

// The web's What's new popup: once per launch, the sheet of what is new on the phone and still unread.
export function WhatsNewWatch() {
    const { unread } = useWhatsNew()
    const pathname = usePathname()
    const opened = useRef(false)

    useEffect(() => {
        if (opened.current || unread.length === 0 || !quietScreen(pathname)) return
        opened.current = true
        router.push('/whats-new')
    }, [unread, pathname])

    return null
}
