'use client'

import { createContext, useContext, useEffect } from 'react'

const MessageMenuHoldContext = createContext<(held: boolean) => void>(() => {})

export const MessageMenuHoldProvider = MessageMenuHoldContext.Provider

// For a view opened from a message. It sits in the message on React's side, so its right clicks and long presses
// reach the menu of the message, which would open in place of the browser's. The menu is off while the view is there.
export function useHoldMessageMenu() {
    const hold = useContext(MessageMenuHoldContext)
    useEffect(() => {
        hold(true)
        return () => hold(false)
    }, [hold])
}
