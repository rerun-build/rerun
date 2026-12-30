import { addonSlugSchema } from '@rerun/contracts'
import { useLocalSearchParams } from 'expo-router'

import { AddOnScreen } from '@/components/settings/addons/AddOnScreen'

export default function AddOnPage() {
    const slug = addonSlugSchema.safeParse(useLocalSearchParams<{ slug: string }>().slug)
    return slug.success ? <AddOnScreen slug={slug.data} /> : null
}
