import { detectInAppBrowser, type InAppBrowser } from '@/lib/in-app-browser'
import { useClientValue } from '@rerun/ui/primitives'

export function useInAppBrowser(): InAppBrowser | null {
    return useClientValue(() => detectInAppBrowser(navigator.userAgent), null)
}
