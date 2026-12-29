import { WHITE_LABEL_APPS_COMMITMENT_MONTHS, type BillingInterval } from '@rerun/contracts'
import type Stripe from 'stripe'

// A buyer who is not acting professionally keeps a 14 day withdrawal right on a distance contract,
// and what Rerun sells is performed immediately: the subscription starts on the spot and the credit
// lands in the workspace the moment the charge succeeds. The right only falls away if
// the buyer expressly asks for that immediate performance and acknowledges what it costs them, so
// the acknowledgement has to be collected before the payment, not written in the Terms alone.
//
// Stripe records the acceptance against the session, which is the evidence a dispute actually turns
// on. See /terms section 2 and /refunds section 7.
//
// Requires a Terms of Service URL in Settings > Checkout and Payment Links, in both test and live
// mode: without it Stripe rejects `consent_collection` and no session is created at all.
//
// The plan and a new white label organization are sold through the app-rendered Checkout, which
// refuses `custom_text`: their acknowledgement is the page's own checkbox, recorded on the session by
// acceptPlanTerms and acceptOrganizationTerms.

const IMMEDIATE_CREDIT_NOTICE =
    'The Rerun credit is added to your workspace as soon as the payment succeeds, and never expires. By continuing you ask for that immediate delivery and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const CREDIT_PURCHASE_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_CREDIT_NOTICE } },
}

const IMMEDIATE_ORGANIZATION_CREDIT_NOTICE =
    'The Rerun credit is added to your organization’s reserve as soon as the payment succeeds, and never expires. By continuing you ask for that immediate delivery and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const ORGANIZATION_CREDIT_PURCHASE_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_ORGANIZATION_CREDIT_NOTICE } },
}

const IMMEDIATE_LIFETIME_NOTICE =
    'Your lifetime code is shown as soon as the payment succeeds. By continuing you ask for that immediate delivery and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const LIFETIME_PURCHASE_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_LIFETIME_NOTICE } },
}

const IMMEDIATE_PARTNER_OFFER_NOTICE =
    'Your plan starts as soon as the payment succeeds. This payment covers your first months, then the plan renews every month at its usual price until you cancel. By continuing you ask for that immediate start and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const PARTNER_OFFER_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_PARTNER_OFFER_NOTICE } },
}

const IMMEDIATE_PLAN_NOTICE =
    'Your plan starts as soon as the payment succeeds, then renews every month until you cancel. By continuing you ask for that immediate start and, if you are a consumer, you accept that your right of withdrawal ends with it.'

// The plan bought on Stripe's own page, from the signed link of an email: the app's checkbox is not there.
export const PLAN_SUBSCRIPTION_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_PLAN_NOTICE } },
}

const IMMEDIATE_SLOT_NOTICE =
    'Your slot opens as soon as you subscribe, and renews every month until you give it back from the app. By continuing you ask for that immediate start and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const LIFETIME_ADDONS_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_SLOT_NOTICE } },
}

const IMMEDIATE_MACHINE_NOTICE =
    'Your machine is resized as soon as you subscribe, and renews every month until you go back to the included size from Billing. By continuing you ask for that immediate start and, if you are a consumer, you accept that your right of withdrawal ends with it.'

export const LIFETIME_MACHINE_CONSENT: Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> = {
    consent_collection: { terms_of_service: 'required' },
    custom_text: { terms_of_service_acceptance: { message: IMMEDIATE_MACHINE_NOTICE } },
}

// An agency reselling Rerun under its own brand acts professionally: no withdrawal right to waive, but
// the White Label Partner Terms bind it on top of the Terms (its clients, the content they host, what
// happens to their workspaces when it stops paying). Stripe records the acceptance on the session; the
// date is the version, bumped when /white-label-terms changes materially, and copied onto the
// organization so the version each one accepted is read without Stripe.
export const WHITE_LABEL_TERMS_VERSION = '2026-12-15'

// The renewal of an ended organization, on Stripe's own page. The sign-up is sold through the
// app-rendered Checkout: its acknowledgement is the page's checkbox, recorded by acceptOrganizationTerms.
export function whiteLabelSubscriptionConsent(partnerTermsUrl: string): Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> {
    const message = `I accept the Terms of Service and the [White Label Partner Terms](${partnerTermsUrl}) on behalf of my business. The subscription starts now, renews every month until it is cancelled, and is billed for the number of client workspaces chosen.`
    return { consent_collection: { terms_of_service: 'required' }, custom_text: { terms_of_service_acceptance: { message } } }
}

// The agency's own apps: bought for a year at a time, or monthly with a commitment and a setup billed
// once, built and published for it from the day it pays.
export function appsPackSubscriptionConsent(partnerTermsUrl: string, interval: BillingInterval): Pick<Stripe.Checkout.SessionCreateParams, 'consent_collection' | 'custom_text'> {
    const terms = interval === 'monthly' ? `The subscription starts now with a ${WHITE_LABEL_APPS_COMMITMENT_MONTHS}-month commitment, then renews every month until it is cancelled; a cancellation asked during the first ${WHITE_LABEL_APPS_COMMITMENT_MONTHS} months takes effect at their end. The setup is billed once, on the first invoice, and starts with it.` : 'The subscription starts now and renews every year until it is cancelled; the setup of the apps starts with it.'
    const message = `I accept the Terms of Service and the [White Label Partner Terms](${partnerTermsUrl}) on behalf of my business. ${terms}`
    return { consent_collection: { terms_of_service: 'required' }, custom_text: { terms_of_service_acceptance: { message } } }
}
