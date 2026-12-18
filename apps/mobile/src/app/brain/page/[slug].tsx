import { useLocalSearchParams } from 'expo-router'

import { PageScreen } from '@/components/brain/PageScreen'

export default function BrainPage() {
    const { slug } = useLocalSearchParams<{ slug: string }>()
    return <PageScreen key={slug} slug={slug} />
}
