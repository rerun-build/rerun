import { Redirect, useLocalSearchParams } from 'expo-router'

// Apps is the first tab of the coworker's card: an older link to it opens the card.
export default function CoworkerAppsLink() {
    const { id, name } = useLocalSearchParams<{ id: string; name?: string }>()
    return <Redirect href={{ pathname: '/coworker/[id]', params: { id, ...(name && { name }) } }} />
}
