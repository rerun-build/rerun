import { rememberAttribution } from '@rerun/analytics/client'
import { analyticsAllowed, detectConsentStatus } from '@rerun/contracts/browser'
import { installMacedonianIntl } from '@rerun/i18n/macedonian-intl'
import { isAnalyticsSurface, isEventsOnlySurface, startAppAnalytics, startAppEventAnalytics, startAppSessionReplay } from '@/lib/analytics'

installMacedonianIntl()
rememberAttribution()

if (isAnalyticsSurface()) {
    if (analyticsAllowed(detectConsentStatus())) startAppAnalytics()
    else startAppSessionReplay()
} else if (isEventsOnlySurface() && analyticsAllowed(detectConsentStatus())) {
    startAppEventAnalytics()
}
