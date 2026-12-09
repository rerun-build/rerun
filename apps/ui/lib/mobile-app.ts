import type { MobileOs } from '@rerun/contracts'

import { landingUrl } from '@/lib/site'

// The landing's redirect a phone opens from the QR code: it goes straight on to its own store.
export const MOBILE_APP_QR_URL = landingUrl('/app')

// Where the app is shown: a computer gets the QR code, a phone gets its own store only.
export type MobileAppDevice = 'desktop' | MobileOs
