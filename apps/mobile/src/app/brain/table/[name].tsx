import { useLocalSearchParams } from 'expo-router'

import { TableScreen } from '@/components/brain/DataScreens'

export default function BrainTable() {
    const { name } = useLocalSearchParams<{ name: string }>()
    return <TableScreen name={name} />
}
