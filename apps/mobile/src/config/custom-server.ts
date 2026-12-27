import { bestEffort, clientServerSchema, type ClientServer } from '@rerun/contracts'
import { reloadAppAsync } from 'expo'
import * as SecureStore from 'expo-secure-store'

import { KEYCHAIN } from '@/auth/secure-storage'

const CUSTOM_SERVER_KEY = 'rerun.server'

const customServerSchema = clientServerSchema.extend({ apiUrl: clientServerSchema.shape.supabaseUrl })
export type CustomServer = ClientServer & { apiUrl: string }

// Read synchronously, before the first module that talks to a server is evaluated: the whole app is
// bound to one server for as long as it runs, and changing it relaunches the app. Readable on a locked
// phone, which CarPlay launches the app on.
export function readCustomServer(): CustomServer | null {
    const raw = SecureStore.getItem(CUSTOM_SERVER_KEY)
    if (!raw) return null
    try {
        const parsed = customServerSchema.safeParse(JSON.parse(raw))
        if (!parsed.success) return null
        // Builds before RER-1724 saved it readable only while unlocked: saved again, the next locked launch reads it.
        bestEffort(SecureStore.setItemAsync(CUSTOM_SERVER_KEY, raw, KEYCHAIN), 'mobile.customServer.resave')
        return parsed.data
    } catch {
        return null
    }
}

// Null goes back to the server the build was made for. The person is signed out before: a session
// belongs to one server's Supabase.
export async function switchServer(server: CustomServer | null): Promise<void> {
    if (server) await SecureStore.setItemAsync(CUSTOM_SERVER_KEY, JSON.stringify(server), KEYCHAIN)
    else await SecureStore.deleteItemAsync(CUSTOM_SERVER_KEY)
    await reloadAppAsync('server changed')
}
