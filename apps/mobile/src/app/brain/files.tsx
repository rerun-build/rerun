import { useLocalSearchParams } from 'expo-router'

import { FolderScreen } from '@/components/brain/DataScreens'

export default function BrainFolder() {
    const { path } = useLocalSearchParams<{ path?: string }>()
    return <FolderScreen path={path ?? ''} />
}
