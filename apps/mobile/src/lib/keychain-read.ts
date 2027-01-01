import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'

// Readable by a launch on a locked phone, and unlike the session it follows the person to a new iPhone.
export const READABLE_WHEN_LOCKED = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

// A push or a widget launches the app in the background, where a locked iPhone refuses a value saved
// before READABLE_WHEN_LOCKED: the read waits for the app to come to the front instead of taking the default.
export function whenUnlocked<T>(read: () => Promise<T>): Promise<T> {
    return read().catch((error: unknown) => {
        if (AppState.currentState === 'active') throw error
        return new Promise<T>((resolve, reject) => {
            const subscription = AppState.addEventListener('change', state => {
                if (state !== 'active') return
                subscription.remove()
                read().then(resolve, reject)
            })
        })
    })
}

export const readWhenUnlocked = (key: string): Promise<string | null> => whenUnlocked(() => SecureStore.getItemAsync(key))
