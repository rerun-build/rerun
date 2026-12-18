import { useLocalSearchParams } from 'expo-router'

import { BrainBoxScreen } from '@/components/brain/BrainBoxScreen'

export default function BrainBox() {
    const { id } = useLocalSearchParams<{ id: string }>()
    return <BrainBoxScreen id={id} />
}
