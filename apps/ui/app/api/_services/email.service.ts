import 'server-only'
import * as React from 'react'
import { AccountSignedOut, AgentNotification, BudgetExhausted, ExpertHireRequest, type ExpertHireRequestProps, LifetimeCode, PartnerOffer, OrganizationBilling, OrganizationCreditOut, OrganizationTeamInvite, type OrganizationTeamInviteProps, organizationBillingSubject, organizationTeamInviteSubject, type OrganizationBillingKind, PublishedAccessCode, SignInCode, WorkspaceInvite, accountSignedOutSubject, agentNotificationTitle, renderEmail, type AccountSignedOutProps, MachineDisk, type MachineDiskProps, RunAlert, type RunAlertProps } from '@rerun/emails'
import { emailTranslator } from '@rerun/emails/i18n'
import type { Locale } from '@rerun/i18n'
import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { brandAppUrl } from '@/lib/brand/urls'
import { APP_URL, IS_PRODUCTION_MAILER, getResendClient as getClient, redirectDelivery, type SendEmailResult } from '@/lib/email/client'
import { emailSender } from '@/lib/email/sender'
import { sendThrottled } from '@/lib/email/throttle'
import { listUnsubscribeHeaders } from '@/lib/email/unsubscribeToken'
import type { EmailedKind } from '@/lib/notifications/routing'

export type { SendEmailResult }

type NotificationEmailInput = {
    to: string
    kind: EmailedKind
    agentName: string
    message: string
    app?: string
    opensConversation?: boolean
    reason?: string
    portraitUrl?: string
    boardUrl?: string
    conversationUrl?: string
    unsubscribeUrl?: string
    locale?: Locale
    brand?: Brand
}

type Delivery = {
    to: string
    brand: Brand
    // Names the email in the logs: "skipping <label> email", "failed to send <label> email".
    label: string
    // What a developer needs where no Resend key is set (a code, a link). Local dev and staging send no
    // email at all, so this log is the only way through there; never on the production mailer, where a
    // logged code would open a real account. Without it, the email is only said to be skipped.
    devHint?: string
    // The List-Unsubscribe headers, on the emails a member can turn off.
    unsubscribe?: { url: string | undefined }
    // Who an answer goes to, instead of the support address of the sender.
    replyTo?: string
    build: () => { element: React.ReactElement; subject: string }
}

async function deliverEmail({ to, brand, label, devHint, unsubscribe, replyTo, build }: Delivery): Promise<SendEmailResult> {
    const resend = getClient()
    if (!resend) {
        if (devHint === undefined) console.warn(`[email] RESEND_API_KEY missing, skipping ${label} email`)
        else if (IS_PRODUCTION_MAILER) console.error(`[email] RESEND_API_KEY missing, skipping ${label} email`)
        else console.warn(`[email] RESEND_API_KEY missing, ${devHint}`)
        return { ok: true, id: null }
    }

    const { element, subject } = build()
    const { html, text } = await renderEmail(element)
    const delivery = redirectDelivery(to, subject)
    const { data, error } = await sendThrottled(() =>
        resend.emails.send({ ...emailSender(brand), ...(replyTo && { replyTo }), to: delivery.to, subject: delivery.subject, html, text, ...(unsubscribe && { headers: listUnsubscribeHeaders(unsubscribe.url) }) }),
    )
    if (error) {
        console.error(`[email] failed to send ${label} email`, error)
        return { ok: false, error: error.message }
    }
    return { ok: true, id: data?.id ?? null }
}

export function sendNotificationEmail(input: NotificationEmailInput): Promise<SendEmailResult> {
    return deliverEmail({ to: input.to, brand: input.brand ?? RERUN_BRAND, label: 'notification', unsubscribe: { url: input.unsubscribeUrl }, build: () => buildNotificationEmail(input) })
}

type BudgetExhaustedEmailInput = {
    to: string
    workspaceName: string | null
    resetLabel?: string
    creditsUrl: string
    boardUrl?: string
    unsubscribeUrl?: string
    locale?: Locale
    brand?: Brand
}

export function sendBudgetExhaustedEmail(input: BudgetExhaustedEmailInput): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to: input.to,
        brand,
        label: 'budget exhausted',
        unsubscribe: { url: input.unsubscribeUrl },
        build: () => {
            const t = emailTranslator(input.locale, brand.name)
            return {
                element: React.createElement(BudgetExhausted, {
                    resetLabel: input.resetLabel,
                    creditsUrl: input.creditsUrl,
                    boardUrl: input.boardUrl,
                    appUrl: brandAppUrl(brand),
                    unsubscribeUrl: input.unsubscribeUrl,
                    locale: input.locale,
                    brand,
                }),
                subject: input.workspaceName ? t('subjects.budgetExhausted', { workspace: input.workspaceName }) : t('budgetExhausted.heading'),
            }
        },
    })
}

type MachineDiskEmailInput = Omit<MachineDiskProps, 'appUrl' | 'brand'> & { to: string; workspaceName: string | null; brand?: Brand }

export function sendMachineDiskEmail({ to, workspaceName, ...input }: MachineDiskEmailInput): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to,
        brand,
        label: 'machine disk',
        unsubscribe: { url: input.unsubscribeUrl },
        build: () => {
            const t = emailTranslator(input.locale, brand.name)
            return {
                element: React.createElement(MachineDisk, { ...input, appUrl: brandAppUrl(brand), brand }),
                subject: t('subjects.machineDisk', { workspace: workspaceName ?? t('common.yourWorkspace'), percent: input.percent }),
            }
        },
    })
}

type RunAlertEmailInput = Omit<RunAlertProps, 'appUrl' | 'brand'> & { to: string; brand: Brand }

// An alert a member set for themselves, and asked to get by email too.
export function sendRunAlertEmail({ to, brand, ...input }: RunAlertEmailInput): Promise<SendEmailResult> {
    return deliverEmail({
        to,
        brand,
        label: 'run alert',
        unsubscribe: { url: input.unsubscribeUrl },
        build: () => ({
            element: React.createElement(RunAlert, { ...input, appUrl: brandAppUrl(brand), brand }),
            subject: emailTranslator(input.locale, brand.name)('subjects.runAlert', { sentence: input.sentence }),
        }),
    })
}

type OrganizationCreditOutEmailInput = {
    to: string
    workspaceName: string | null
    consoleUrl: string
    boardUrl?: string
    locale: Locale
    brand: Brand
}

// To the team of an organization: one of the workspaces it runs has no credit left.
export function sendOrganizationCreditOutEmail({ to, ...props }: OrganizationCreditOutEmailInput): Promise<SendEmailResult> {
    return deliverEmail({
        to,
        brand: props.brand,
        label: 'organization credit',
        build: () => {
            const t = emailTranslator(props.locale, props.brand.name)
            return {
                element: React.createElement(OrganizationCreditOut, { ...props, appUrl: brandAppUrl(props.brand) }),
                subject: props.workspaceName ? t('subjects.organizationCreditOut', { workspaceName: props.workspaceName }) : t('organizationCreditOut.preview'),
            }
        },
    })
}

type OrganizationTeamInviteEmailInput = Omit<OrganizationTeamInviteProps, 'appUrl' | 'brand'> & { to: string; brand: Brand }

export function sendOrganizationTeamInviteEmail({ to, ...props }: OrganizationTeamInviteEmailInput): Promise<SendEmailResult> {
    return deliverEmail({
        to,
        brand: props.brand,
        label: 'organization team invite',
        build: () => ({
            element: React.createElement(OrganizationTeamInvite, { ...props, appUrl: brandAppUrl(props.brand) }),
            subject: organizationTeamInviteSubject(props),
        }),
    })
}

type OrganizationBillingEmailInput = {
    to: string
    kind: OrganizationBillingKind
    organizationName: string
    clientName?: string
    workspaces?: number
    addedWorkspaces?: number
    amountLabel?: string
    monthlyLabel?: string
    trialEndLabel?: string
    trialDays?: number
    deletionLabel?: string
    actionUrl: string
    locale?: Locale
}

// To an owner of an organization, about what it pays Rerun: always in Rerun's own brand, since Rerun is
// who bills the agency, whatever brand its clients see.
export function sendOrganizationBillingEmail({ to, ...props }: OrganizationBillingEmailInput): Promise<SendEmailResult> {
    return deliverEmail({
        to,
        brand: RERUN_BRAND,
        label: `organization ${props.kind}`,
        devHint: `organization ${props.kind} email for ${to}: ${props.actionUrl}`,
        build: () => ({
            element: React.createElement(OrganizationBilling, { ...props, appUrl: APP_URL, brand: RERUN_BRAND }),
            subject: organizationBillingSubject(props),
        }),
    })
}

// To an owner of an organization listed on the Experts page: in Rerun's brand, since the page is
// Rerun's, and answered straight to the visitor.
export function sendExpertHireRequestEmail({ to, ...props }: Omit<ExpertHireRequestProps, 'appUrl'> & { to: string }): Promise<SendEmailResult> {
    return deliverEmail({
        to,
        brand: RERUN_BRAND,
        label: 'expert hire request',
        replyTo: props.visitorEmail,
        build: () => ({
            element: React.createElement(ExpertHireRequest, { ...props, appUrl: APP_URL }),
            subject: emailTranslator(props.locale)('subjects.expertHireRequest', { visitor: props.visitorName, expert: props.expertName }),
        }),
    })
}

export function sendAccountSignedOutEmail({ to, ...input }: Omit<AccountSignedOutProps, 'appUrl'> & { to: string }): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to,
        brand,
        label: 'account signed out',
        unsubscribe: { url: input.unsubscribeUrl },
        build: () => ({
            element: React.createElement(AccountSignedOut, { ...input, brand, appUrl: brandAppUrl(brand) }),
            subject: accountSignedOutSubject(input, emailTranslator(input.locale, brand.name)),
        }),
    })
}

type WorkspaceInviteEmailInput = {
    to: string
    workspaceName: string
    inviteUrl: string
    invitedByEmail?: string
    boardUrl?: string
    locale?: Locale
    brand?: Brand
}

export function sendWorkspaceInviteEmail(input: WorkspaceInviteEmailInput): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to: input.to,
        brand,
        label: 'workspace invite',
        build: () => ({
            element: React.createElement(WorkspaceInvite, {
                workspaceName: input.workspaceName,
                inviteUrl: input.inviteUrl,
                invitedByEmail: input.invitedByEmail,
                boardUrl: input.boardUrl,
                appUrl: brandAppUrl(brand),
                locale: input.locale,
                brand,
            }),
            subject: emailTranslator(input.locale, brand.name)('subjects.workspaceInvite', { workspaceName: input.workspaceName }),
        }),
    })
}

export function sendPublishedAccessCodeEmail(input: { to: string; code: string; workspaceName: string; pageTitle: string; expiresInMinutes: number; locale?: Locale; brand?: Brand }): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to: input.to,
        brand,
        label: 'published access code',
        devHint: `published access code for ${input.to}: ${input.code}`,
        build: () => ({
            element: React.createElement(PublishedAccessCode, { ...input, brand, appUrl: brandAppUrl(brand) }),
            subject: emailTranslator(input.locale, brand.name)('subjects.publishedAccessCode', { pageTitle: input.pageTitle, code: input.code }),
        }),
    })
}

export function sendLifetimeCodeEmail(input: { to: string; code: string; locale?: Locale }): Promise<SendEmailResult> {
    return deliverEmail({
        to: input.to,
        brand: RERUN_BRAND,
        label: 'lifetime code',
        devHint: `lifetime code for ${input.to}: ${input.code}`,
        build: () => ({
            element: React.createElement(LifetimeCode, { code: input.code, redeemUrl: `${APP_URL}/redeem?code=${encodeURIComponent(input.code)}`, appUrl: APP_URL, locale: input.locale }),
            subject: emailTranslator(input.locale)('subjects.lifetimeCode', { code: input.code }),
        }),
    })
}

// The link that puts a partner's paid offer on a workspace (/offer/claim), for the buyer who closed
// the tab before signing in.
export function sendPartnerOfferEmail(input: { to: string; partner: string; months: number; claimUrl: string; locale?: Locale }): Promise<SendEmailResult> {
    return deliverEmail({
        to: input.to,
        brand: RERUN_BRAND,
        label: 'partner offer',
        devHint: `partner offer link for ${input.to}: ${input.claimUrl}`,
        build: () => ({
            element: React.createElement(PartnerOffer, { partner: input.partner, months: input.months, claimUrl: input.claimUrl, appUrl: APP_URL, locale: input.locale }),
            subject: emailTranslator(input.locale)('subjects.partnerOffer', { partner: input.partner }),
        }),
    })
}

export function sendSignInCodeEmail(input: { to: string; code: string; signInUrl?: string; expiresInMinutes: number; locale?: Locale; brand?: Brand }): Promise<SendEmailResult> {
    const brand = input.brand ?? RERUN_BRAND
    return deliverEmail({
        to: input.to,
        brand,
        label: 'sign-in code',
        devHint: `sign-in code for ${input.to}: ${input.code}`,
        build: () => ({
            element: React.createElement(SignInCode, { code: input.code, signInUrl: input.signInUrl, expiresInMinutes: input.expiresInMinutes, appUrl: brandAppUrl(brand), locale: input.locale, brand }),
            subject: emailTranslator(input.locale, brand.name)('subjects.signInCode', { code: input.code }),
        }),
    })
}

function buildNotificationEmail({ kind, app, opensConversation, brand = RERUN_BRAND, ...input }: NotificationEmailInput): { element: React.ReactElement; subject: string } {
    const t = emailTranslator(input.locale, brand.name)
    const appUrl = brandAppUrl(brand)
    return {
        subject: agentNotificationTitle({ kind, agentName: input.agentName, app }, t),
        element: React.createElement(AgentNotification, { ...input, kind, app, opensConversation, brand, appUrl }),
    }
}
