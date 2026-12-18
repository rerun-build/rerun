import { useLocalSearchParams } from 'expo-router'

import { SkillScreen } from '@/components/brain/SkillScreens'

export default function BrainSkill() {
    const { slug } = useLocalSearchParams<{ slug: string }>()
    return <SkillScreen slug={slug} />
}
