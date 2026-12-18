import { useLocalSearchParams } from 'expo-router'

import { PageScreen } from '@/components/brain/PageScreen'

// A new page, filed under `box` when given.
export default function BrainNewPage() {
    const { box } = useLocalSearchParams<{ box?: string }>()
    return <PageScreen slug={null} box={box} />
}
