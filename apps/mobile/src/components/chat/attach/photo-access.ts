import type { PermissionResponse } from 'expo-media-library/legacy'
import { useEffect, useState } from 'react'
import { Platform } from 'react-native'

import { mediaLibrary } from '@/lib/media-library'

type PhotoAccess = 'ask' | 'all' | 'off'

async function accessIn(reading: Promise<PermissionResponse>): Promise<PhotoAccess> {
    try {
        const { status, accessPrivileges } = await reading
        if (accessPrivileges === 'all') return 'all'
        return status === 'undetermined' ? 'ask' : 'off'
    } catch {
        return 'off'
    }
}

// Until the app may see every photo, iOS writes its own notice over the row of recent ones, too tall for it.
// Android's row needs no access. null while it is read.
export function usePhotoAccess() {
    const [access, setAccess] = useState<PhotoAccess | null>(Platform.OS === 'ios' ? (mediaLibrary ? null : 'off') : 'all')

    useEffect(() => {
        if (Platform.OS !== 'ios' || !mediaLibrary) return
        let open = true
        void accessIn(mediaLibrary.getPermissionsAsync()).then(read => open && setAccess(read))
        return () => {
            open = false
        }
    }, [])

    const ask = async (): Promise<PhotoAccess> => {
        const answered = mediaLibrary ? await accessIn(mediaLibrary.requestPermissionsAsync()) : 'off'
        setAccess(answered)
        return answered
    }

    return { access, ask }
}
