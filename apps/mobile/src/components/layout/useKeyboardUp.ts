import { type RefObject, useEffect, useState } from 'react'
import { Keyboard, type KeyboardEvent, Platform, type ScrollViewInstance } from 'react-native'

// Whether the keyboard is up, and on Android the room a sheet's form needs under it. An Android form
// sheet is not resized by the keyboard and `automaticallyAdjustKeyboardInsets` is iOS only: there the
// part of the sheet the keyboard covers is room left under the form, so it scrolls above it. The sheet
// starts under the status bar and runs past the screen's bottom: the keyboard's height alone falls short.
export function useKeyboardUp(sheet: RefObject<ScrollViewInstance | null>) {
    const [up, setUp] = useState(false)
    const [androidRoom, setAndroidRoom] = useState(0)
    useEffect(() => {
        const shown = (event: KeyboardEvent) => {
            setUp(true)
            if (Platform.OS !== 'android') return
            const keyboardTop = event.endCoordinates.screenY
            sheet.current?.measureInWindow((_x, y, _width, height) => setAndroidRoom(Math.max(0, y + height - keyboardTop)))
        }
        const hidden = () => {
            setUp(false)
            setAndroidRoom(0)
        }
        const subscriptions = [Keyboard.addListener('keyboardWillShow', shown), Keyboard.addListener('keyboardDidShow', shown), Keyboard.addListener('keyboardWillHide', hidden), Keyboard.addListener('keyboardDidHide', hidden)]
        return () => subscriptions.forEach(subscription => subscription.remove())
    }, [sheet])
    return { up, androidRoom }
}
