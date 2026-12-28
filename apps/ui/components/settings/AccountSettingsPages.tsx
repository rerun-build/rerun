'use client'

import { resendLiveSignInCode } from '@/app/(authflow)/(onboarding)/auth/actions'
import {
    deleteMyAccountAction,
    getAccountDeletionStatusAction,
    getSignInMethodsAction,
    prepareEmailChangeAction,
    removeMyAvatarAction,
    syncAccountEmailAction,
    updateMyNameAction,
    uploadMyAvatarAction,
    type SignInMethods,
} from '@/app/api/_actions/account.actions'
import type { ActionResult } from '@/app/api/_actions/space.actions'
import { DeleteAccountPanel } from '@/components/account/DeleteAccountPanel'
import { DesktopAppPanel } from '@/components/account/DesktopAppPanel'
import { DisplayPanel } from '@/components/account/DisplayPanel'
import { LanguagePanel } from '@/components/account/LanguagePanel'
import { MicrophonePanel } from '@/components/account/MicrophonePanel'
import { ProfileOverview } from '@/components/account/ProfileOverview'
import { ProfilePanel } from '@/components/account/ProfilePanel'
import { SignInMethodsPanel } from '@/components/account/SignInMethodsPanel'
import { useLanguageChoice } from '@/components/account/useLanguageChoice'
import { EmailCodeForm } from '@/components/auth/EmailCodeForm'
import { AccountEmails, CoworkerAlertsLink } from '@/components/notifications/settings/NotificationChannels'
import { useBrand } from '@/components/brand/BrandProvider'
import { SettingsPageSection } from '@/components/settings/SettingsPageFrame'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { PanelEditorBody, PanelEditorShell } from '@/components/ui/panel-editor'
import { PanelSteps } from '@/components/ui/panel-steps'
import { useErrorText } from '@/hooks/useErrorText'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import type { AccountDeletionBlocker } from '@/lib/auth/account-deletion'
import { forgetLinkIntent, rememberLinkIntent } from '@/lib/auth/link-intent'
import { OAUTH_PROVIDER_CONFIG, type OAuthProvider } from '@/lib/auth/oauth-providers'
import { realEmail } from '@/lib/auth/placeholder-email'
import { displayNameOf, readProfile } from '@/lib/auth/user-profile'
import { desktopShell } from '@/lib/desktop-shell/client'
import { MailIcon, PhoneIcon } from '@/lib/icons'
import { detectInAppBrowser } from '@/lib/in-app-browser'
import { routes } from '@/lib/routes'
import { useBillingStore } from '@/stores/billing.store'
import { useSettingsStore } from '@/stores/settings.store'
import { createClient } from '@/supabase/client'
import { useSession } from '@/supabase/session/SessionProvider'
import { PHONE_ENABLED } from '@rerun/cloud/phone'
import { PhoneChangeForm } from '@rerun/cloud/phone.client'
import { isWhiteLabel } from '@rerun/contracts'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

function unwrap(result: ActionResult, errorText: ReturnType<typeof useErrorText>) {
    if (!result.ok) throw new Error(errorText(result))
}

// The name and the photo ride on the session's user, so reading them back is a token refresh.
async function refreshSession() {
    await createClient().auth.refreshSession()
}

function ProfileForm() {
    const { session } = useSession()
    const errorText = useErrorText()
    const authUser = session?.user
    if (!authUser) return null
    const profile = readProfile(authUser)

    const uploadAvatar = async (file: File) => {
        const formData = new FormData()
        formData.append('file', file)
        unwrap(await uploadMyAvatarAction(formData), errorText)
        await refreshSession()
    }

    const removeAvatar = async () => {
        unwrap(await removeMyAvatarAction(), errorText)
        await refreshSession()
    }

    const saveName = async (name: string) => {
        unwrap(await updateMyNameAction({ name }), errorText)
        await refreshSession()
    }

    return <ProfilePanel name={profile.name ?? ''} avatarUrl={profile.avatarUrl} fallbackLabel={realEmail(authUser.email)} uploadAvatar={uploadAvatar} removeAvatar={removeAvatar} saveName={saveName} />
}

type SignInStep = 'list' | 'email' | 'phone'

function SignInMethodsSection({ step, setStep }: { step: SignInStep; setStep: (step: SignInStep) => void }) {
    const t = useTranslations('dialogs.account')
    const errorText = useErrorText()
    const { refreshPhoneStatus } = useSession()
    const emailOnly = isWhiteLabel(useBrand())
    const [methods, setMethods] = useState<SignInMethods | null>(null)
    const [busyProvider, setBusyProvider] = useState<OAuthProvider | null>(null)
    const [inAppBrowser] = useState(() => !!detectInAppBrowser(navigator.userAgent))

    const show = (result: Awaited<ReturnType<typeof getSignInMethodsAction>>) => {
        if (result.ok) setMethods(result.methods)
        else toast.error(errorText(result))
    }
    const load = async () => show(await getSignInMethodsAction())

    // Read once as the methods mount; `show` only formats what comes back.
    useEffect(() => {
        let mounted = true
        void getSignInMethodsAction().then(result => {
            if (mounted) show(result)
        })
        return () => {
            mounted = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const backToList = async () => {
        await load()
        setStep('list')
    }

    const sendEmailCode = async (email: string) => {
        unwrap(await prepareEmailChangeAction({ email }), errorText)
        const live = await resendLiveSignInCode(email)
        if (live.resent) return live.held ? 'held' : undefined
        const { error } = await createClient().auth.updateUser({ email })
        if (error) throw error
    }

    const verifyEmailCode = async (email: string, code: string) => {
        const { data, error } = await createClient().auth.verifyOtp({ email, token: code, type: 'email_change' })
        if (error) throw error
        // Supabase answers a success while the change still waits on the current address, which is
        // how a project left on double confirmation behaves.
        if (data.user?.email?.toLowerCase() !== email) throw new Error(t('emailChangeNeedsCurrentAddress'))
        void syncAccountEmailAction()
        toast.success(t('emailUpdated'))
        await backToList()
    }

    const onPhoneChanged = async () => {
        // An account born from a number is filed under it, so its address just moved with it.
        await Promise.all([refreshSession(), refreshPhoneStatus()])
        toast.success(t('phoneUpdated'))
        await backToList()
    }

    // Never the fallback of the sign-in button: a plain sign-in from here would leave this account
    // for another one.
    const connectProvider = async (provider: OAuthProvider) => {
        const { label, queryParams } = OAUTH_PROVIDER_CONFIG[provider]
        setBusyProvider(provider)
        rememberLinkIntent(provider)
        const { error } = await createClient().auth.linkIdentity({ provider, options: { redirectTo: `${window.location.origin}${routes.authCallback}`, queryParams } })
        if (!error) return
        forgetLinkIntent()
        setBusyProvider(null)
        toast.error(t('connectFailed', { provider: label }))
    }

    const disconnectProvider = async (provider: OAuthProvider) => {
        const { label } = OAUTH_PROVIDER_CONFIG[provider]
        const failure = t('disconnectFailed', { provider: label })
        setBusyProvider(provider)
        try {
            const supabase = createClient()
            const { data, error: readError } = await supabase.auth.getUserIdentities()
            const identity = data?.identities.find(candidate => candidate.provider === provider)
            if (readError || !identity) throw new Error(failure)
            const { error } = await supabase.auth.unlinkIdentity(identity)
            if (error) throw new Error(error.code === 'single_identity_not_deletable' ? t('onlySignInMethod', { provider: label }) : failure)
            await refreshSession()
            toast.success(t('disconnected', { provider: label }))
            await load()
        } catch (error) {
            toast.error(error instanceof Error ? error.message : failure)
        } finally {
            setBusyProvider(null)
        }
    }

    useSettingsSubPage(
        step === 'email'
            ? { key: 'email', icon: MailIcon, title: methods?.email ? t('changeEmail') : t('addEmail'), description: methods?.email ?? undefined, onBack: () => setStep('list') }
            : step === 'phone' && !emailOnly
              ? { key: 'phone', icon: PhoneIcon, title: methods?.phone ? t('changePhone') : t('addPhone'), description: methods?.phone?.number, onBack: () => setStep('list') }
              : null
    )

    if (step === 'email') {
        return (
            <PanelSteps stepKey="email" depth={1}>
                <PanelEditorShell>
                    <PanelEditorBody>
                        <div className="mx-auto w-full max-w-sm py-4">
                            <EmailCodeForm purpose="change" sendCode={sendEmailCode} verifyCode={verifyEmailCode} />
                        </div>
                    </PanelEditorBody>
                </PanelEditorShell>
            </PanelSteps>
        )
    }

    if (step === 'phone' && !emailOnly) {
        return (
            <PanelSteps stepKey="phone" depth={1}>
                <PanelEditorShell>
                    <PanelEditorBody>
                        <div className="mx-auto w-full max-w-sm py-4">
                            <PhoneChangeForm onChanged={onPhoneChanged} />
                        </div>
                    </PanelEditorBody>
                </PanelEditorShell>
            </PanelSteps>
        )
    }

    return (
        <PanelSteps stepKey="list" depth={0}>
            <SignInMethodsPanel
                methods={methods}
                unavailableReasons={inAppBrowser ? { google: t('googleNeedsBrowser') } : undefined}
                busyProvider={busyProvider}
                onChangeEmail={() => setStep('email')}
                onChangePhone={PHONE_ENABLED && !emailOnly ? () => setStep('phone') : undefined}
                emailOnly={emailOnly}
                onConnect={connectProvider}
                onDisconnect={disconnectProvider}
            />
        </PanelSteps>
    )
}

function DeleteAccount() {
    const { workspace, signOut } = useSession()
    const errorText = useErrorText()
    const setOpen = useSettingsStore(state => state.setOpen)
    const openBilling = useBillingStore(state => state.openBilling)
    const [blockers, setBlockers] = useState<AccountDeletionBlocker[] | null>(null)

    useEffect(() => {
        let mounted = true
        void getAccountDeletionStatusAction().then(result => {
            if (!mounted) return
            if (result.ok) setBlockers(result.blockers)
            else toast.error(errorText(result))
        })
        return () => {
            mounted = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const openBillingPanel = () => {
        setOpen(false)
        openBilling()
    }

    const deleteAccount = async (confirmation: string) => {
        unwrap(await deleteMyAccountAction({ confirmation }), errorText)
        setOpen(false)
        await signOut()
    }

    return <DeleteAccountPanel blockers={blockers} currentWorkspaceId={workspace?.id ?? null} onOpenBilling={openBillingPanel} deleteAccount={deleteAccount} />
}

function Language() {
    const { value, change } = useLanguageChoice()
    return <LanguagePanel value={value} onChange={change} />
}

function Overview({ onEdit }: { onEdit: () => void }) {
    const { session } = useSession()
    const authUser = session?.user
    if (!authUser) return null
    const profile = readProfile(authUser)
    const email = realEmail(authUser.email)
    return <ProfileOverview person={{ name: displayNameOf(authUser) ?? '', avatarUrl: profile.avatarUrl }} email={email} memberSince={authUser.created_at ?? null} onEdit={onEdit} />
}

// Who you are and how you get in, on one page: your year and its card, the profile, the ways to sign
// in, and at the very end closing the account, where nobody reaches it by mistake. Changing the email
// or the phone takes the whole page, as a step the header goes back from.
export function AccountProfilePage() {
    const t = useTranslations('layout.settings')
    const landing = useSettingsStore(state => state.landing)
    const [signInStep, setSignInStep] = useState<SignInStep>(landing.signInStart ?? 'list')
    const photo = useRef<HTMLElement>(null)
    const signIn = useRef<HTMLElement>(null)
    const danger = useRef<HTMLElement>(null)

    useEffect(() => {
        const section = landing.section === 'sign-in' ? signIn : landing.section === 'danger' ? danger : null
        section?.current?.scrollIntoView({ block: 'start' })
    }, [landing.section])

    if (signInStep !== 'list') return <SignInMethodsSection step={signInStep} setStep={setSignInStep} />

    const editProfile = () => photo.current?.scrollIntoView({ behavior: document.documentElement.hasAttribute('data-reduce-motion') ? 'auto' : 'smooth', block: 'start' })

    return (
        <>
            <SettingsPageSection>
                <Overview onEdit={editProfile} />
            </SettingsPageSection>
            <SettingsPageSection ref={photo} title={t('sections.photo')}>
                <ProfileForm />
            </SettingsPageSection>
            <SettingsPageSection ref={signIn} title={t('sections.signIn')}>
                <div className="px-3 pb-3">
                    <SignInMethodsSection step={signInStep} setStep={setSignInStep} />
                </div>
            </SettingsPageSection>
            <SettingsPageSection ref={danger} title={t('dangerZone')} tone="destructive">
                <DeleteAccount />
            </SettingsPageSection>
        </>
    )
}

// What changes only for you: the language, how the app looks, the microphone, and on the desktop app how it behaves.
export function AccountPreferencesPage() {
    const t = useTranslations('layout.settings')
    const showDesktop = useClientValue(() => desktopShell('settings') !== null, false)
    return (
        <>
            <SettingsPageSection>
                <div className="flex flex-col gap-5 px-4 py-5">
                    <Language />
                    <DisplayPanel />
                    <MicrophonePanel />
                </div>
            </SettingsPageSection>
            {showDesktop && (
                <SettingsPageSection title={t('sections.desktop')}>
                    <DesktopAppPanel />
                </SettingsPageSection>
            )}
        </>
    )
}

// The emails of the account itself (billing, Rerun's news): the same in every workspace. The coworkers'
// alerts are looked for here too, so a row points to where each workspace sets them.
export function AccountEmailsPage() {
    const { prefs, update } = useNotificationPrefs()
    const { session } = useSession()
    const openSettings = useSettingsStore(state => state.openSettings)
    return (
        <div className="flex flex-col gap-5 px-4 py-5">
            <AccountEmails email={realEmail(session?.user.email)} categories={prefs.categories} onChange={(category, value) => update({ categories: { [category]: value } })} />
            <CoworkerAlertsLink onOpen={() => openSettings('coworker_notifications')} />
        </div>
    )
}
