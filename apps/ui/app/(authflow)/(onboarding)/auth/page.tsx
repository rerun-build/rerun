import { PreferredCurrency } from '@rerun/ui/forms'
import { AuthTerms } from '@/components/auth/AuthShell'
import { RerunOnly } from '@/components/brand/RerunOnly'
import { OnboardingHeading, OnboardingPage, OnboardingStepLayout } from '@/components/onboarding/OnboardingPage'
import { LazyShowcase } from '@/components/onboarding/panels/LazyPanels'
import { SignInSettingsMenu } from '@/components/onboarding/SignInSettingsMenu'
import { TrustStrip } from '@/components/onboarding/TrustStrip'
import { AgencySubtitle } from '@/ee/components/organization/start/AgencySubtitle'
import { LazyAgencyShowcase } from '@/ee/components/organization/start/LazyAgencyShowcase'
import { ReferralInvite } from '@/ee/components/referrals/ReferralInvite'
import { agencyOfferOf } from '@/ee/lib/organizations/agency-offer'
import { REFERRAL_COOKIE } from '@/ee/lib/billing/referral'
import { referrerOfCode } from '@/ee/services/referral-attach.service'
import { isTellaAutoCapture } from '@/lib/auth/tella-auto-capture'
import { MOVED_PARAM } from '@/lib/brand/host-paths'
import { requestSite } from '@/lib/brand/request-site'
import { getBrand } from '@/lib/brand/server'
import { detectInAppBrowser } from '@/lib/in-app-browser'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { passwordSignInAllowed } from '@rerun/cloud/organizations.server'
import { readUserCount } from '@rerun/cloud/testimonials.server'
import { detectMobileOs, isWhiteLabel } from '@rerun/contracts'
import { isStableLocale, LOCALE_COOKIE } from '@rerun/i18n'
import { getTranslations } from 'next-intl/server'
import { cookies, headers } from 'next/headers'
import { Suspense } from 'react'
import { AuthPageMethods } from './AuthPageMethods'

// Where the number sits is picked here, from the request, so a phone never paints the computer's
// layout first, nor an in-app browser the Google button it cannot use. Apple is drawn everywhere.
export default async function AuthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const requestHeaders = await headers()
    const userAgent = requestHeaders.get('user-agent') ?? ''
    const phoneLeadsAlone = detectMobileOs(userAgent) !== null
    const showGoogle = !detectInAppBrowser(userAgent)
    const t = await getTranslations('auth.page')
    const invitedOnly = isWhiteLabel(await getBrand())
    const site = await requestSite()
    const passwordAllowed = site.kind === 'organization' && !site.suspended && (await passwordSignInAllowed(site.organizationId))
    const search = await searchParams
    const moved = invitedOnly && search[MOVED_PARAM] !== undefined
    const cookieStore = await cookies()
    const chosenLocale = cookieStore.get(LOCALE_COOKIE)?.value
    const referrer = invitedOnly ? null : await referrerOfCode(cookieStore.get(REFERRAL_COOKIE)?.value)
    const userCount = invitedOnly ? 0 : await readUserCount()
    // An agency on its way from the white label page to its organization's form.
    const agency = ORGANIZATIONS_ENABLED && !invitedOnly ? agencyOfferOf(typeof search.next === 'string' ? search.next : null) : null
    const title = agency ? t('agency.title') : invitedOnly ? t('invited.title') : t('title')
    const subtitle = agency ? (
        <PreferredCurrency fixed>
            <AgencySubtitle offer={agency} />
        </PreferredCurrency>
    ) : moved ? (
        t('invited.moved')
    ) : invitedOnly ? (
        t('invited.subtitle')
    ) : (
        t('subtitle')
    )
    return (
        <OnboardingPage
            stepKey="signin"
            corner={<SignInSettingsMenu language={isStableLocale(chosenLocale) ? chosenLocale : null} className="ms-auto" />}
            panel={
                agency ? (
                    <PreferredCurrency fixed>
                        <LazyAgencyShowcase offer={agency} />
                    </PreferredCurrency>
                ) : (
                    <LazyShowcase />
                )
            }
            brandPanel={invitedOnly}
            footer={
                <p className="max-w-sm pt-10 text-center text-xs text-muted-foreground text-balance">
                    <AuthTerms />
                </p>
            }
        >
            <OnboardingStepLayout below={<TrustStrip userCount={userCount} />} heading={<OnboardingHeading title={title} subtitle={subtitle} />}>
                <div className="flex flex-col gap-6">
                    {referrer && (
                        <RerunOnly>
                            <ReferralInvite referrer={referrer} />
                        </RerunOnly>
                    )}
                    <Suspense fallback={null}>
                        <AuthPageMethods phoneLeadsAlone={phoneLeadsAlone} showGoogle={showGoogle} skipCaptcha={isTellaAutoCapture(requestHeaders)} invitedOnly={invitedOnly} passwordAllowed={passwordAllowed} />
                    </Suspense>
                </div>
            </OnboardingStepLayout>
        </OnboardingPage>
    )
}
