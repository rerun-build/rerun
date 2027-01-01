import { useRef } from 'react'

import type { WriteGuard } from './WriteGuard'

// The rows of a menu that change something. A note opened while its menu closes is dismissed by the focus going back
// to the menu's button: a refused row waits for that, and its note then points at the button.
export function useMenuGuard({ block, allow }: WriteGuard) {
    const trigger = useRef<HTMLButtonElement>(null)
    const refused = useRef(false)
    return {
        trigger,
        onSelect: (run: () => void) => () => {
            if (block) refused.current = true
            else run()
        },
        onCloseAutoFocus: (event: Event) => {
            if (!refused.current) return
            refused.current = false
            event.preventDefault()
            trigger.current?.focus()
            allow(() => {})()
        },
    }
}
