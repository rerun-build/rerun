import { useClientValue } from '@rerun/ui/primitives'

import { isApplePlatform } from '@/lib/platform'

const readClient = () => (isApplePlatform() ? '⌘' : 'Ctrl')

// The modifier a shortcut is printed with. 'Ctrl' on the server and through hydration.
export function useModKeyLabel(): string {
    return useClientValue(readClient, 'Ctrl')
}
