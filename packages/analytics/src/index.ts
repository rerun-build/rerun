import { isRecord } from '@rerun/contracts'

export type SignupMethod = 'google' | 'apple' | 'email' | 'phone'

// Holds the SignupMethod of an account about to be born, until the app sees it born and emits
// `account_created`. Shared across the subdomains, so whoever clears it server-side needs the domain.
export const SIGNUP_INTENT_COOKIE = 'rr_signup_intent'

export { sharedCookieDomain } from '@rerun/contracts'

// Where the account form was shown. Every account is born on the sign-in page since 17/11/2026: the
// other surfaces (`welcome_wall`, `foreman_intake`, `signin_dialog`, `ready_made_arrival`) only remain
// in the events sent before. The mobile app's sign-in screen reports as this one too, told apart by `platform`.
export type SignupSurface = 'auth_page'
// Before 2026-10-13 the phone form reported no step at all, so its abandons read 'email', and the
// email code step read 'code'.
export type SignupStep = 'phone' | 'phone_code' | 'email' | 'email_code'
export type SignupAbandonTrigger = 'tab_hidden' | 'page_left' | 'dismissed'
export type SignupLeaveEvent = 'hidden' | 'pagehide' | 'dismissed'

const CODE_PENDING: ReadonlySet<SignupStep> = new Set(['phone_code', 'email_code'])

// Going to the background is how a person reads the code we just sent them, so it only counts as
// giving up while no code is out. Leaving the page (or the app) or closing the dialog counts at every step.
export function abandonTrigger(event: SignupLeaveEvent, step: SignupStep): SignupAbandonTrigger | null {
    if (event === 'dismissed') return 'dismissed'
    if (event === 'pagehide') return 'page_left'
    return CODE_PENDING.has(step) ? null : 'tab_hidden'
}

export function signupStep(method: 'phone' | 'email', codeSent = false): SignupStep {
    return codeSent ? `${method}_code` : method
}
export type BillingPeriod = 'monthly' | 'annual'
// A trial lasts five days, started through the card form ('card_required_5d') or, on the cardless
// arm of the trial test relaunched on 2026-10-22, without one ('no_card_5d'). The other literals name
// the trials of before and stay so those events keep a name: 'no_card_7d' between 2026-08-19 and
// 2026-09-05, then 'card_required_7d', then three days with a card ('card_required_3d') or without
// one ('no_card_3d'). 'store_3d' is the trial the mobile app sells through its store (App Store,
// Google Play), behind the store's own payment sheet, since RER-1227.
export type TrialType = 'card_required_5d' | 'no_card_5d' | 'no_card_3d' | 'card_required_3d' | 'card_required_7d' | 'no_card_7d' | 'store_3d'

// Who billed a subscription: Stripe on the web, or the store the mobile app was installed from.
export type BillingProviderProp = 'stripe' | 'apple' | 'google'
export type StoreProviderProp = 'apple' | 'google'
// What a product of the stores grants, as the hub's catalogue names it.
export type StoreProductKindProp = 'plan' | 'linkedin_slot' | 'whatsapp_slot' | 'machine' | 'storage' | 'credit'
// `surface`: where the app offered it (a paywall, the plan-less Home, a sheet opened by a need, the
// Subscription page); `trial`: the plan's free days were part of the offer.
export type StorePurchaseProps = { provider: StoreProviderProp; product_id: string; kind: StoreProductKindProp; surface?: string; trial?: boolean }

export type ExpertProps = {
    expert_id: string
    expert_slug: string
}

// One PostHog person per expert, shared by every event about its profile (a request, a removal):
// its address is the stable key across them.
export function expertDistinctId(expert: { id: string; email?: string | null }): string {
    return expert.email?.trim().toLowerCase() || `expert:${expert.id}`
}

// A phone number typed to sign in, the one the prompt asks a trial owner for after their first
// coworker, or the one an account moves to from its settings.
export type PhoneVerificationContext = 'sign_in' | 'prompt' | 'settings'
export type CaptchaProvider = 'turnstile' | 'hcaptcha'
export type DesktopWindowProp = 'quick_ask' | 'coworker_dock' | 'notch_island'
export type PhoneDeliveryStatus = 'sent' | 'delivered' | 'undelivered' | 'failed' | 'verified'

export type OnboardingArrival = 'template' | 'share' | 'prompt' | 'none'

// How a coworker came to be: a template installed, built from nothing (a prompt, a suggestion, the
// Chief of Staff), a copy of another one, or a share link.
export type CoworkerOrigin = 'template' | 'blank' | 'duplicate' | 'share'

export type AgentRunProps = {
    agent_id: string
    workspace_id?: number
    session_id?: string
    run_id?: string
    steps?: number
    model?: string
    cost_micros?: number
}

// The click ids are the ones the ad networks append (Meta, Google, X, LinkedIn): without them two ads
// of the same campaign cannot be told apart.
export const ATTRIBUTION_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbclid', 'gclid', 'twclid', 'li_fat_id', 'referrer_domain'] as const
export type AttributionKey = (typeof ATTRIBUTION_KEYS)[number]
export type Attribution = Partial<Record<AttributionKey, string>>

// The visit a person first came on, never rewritten, and the last one a campaign or an ad brought
// them on, which is the first one until another comes.
export type AttributionTouches = { first: Attribution; last: Attribution }

export const ATTRIBUTION_COOKIE = 'rr_attribution'
export const LAST_ATTRIBUTION_COOKIE = 'rr_last_attribution'

// Every key at this length, once the JSON is URL-encoded, stays under the 4 KB of a cookie, and under
// the 500 characters Stripe takes per metadata value. A real click id is under 200.
const ATTRIBUTION_VALUE_MAX = 255

// A control character (NUL) or half of an emoji makes `jsonb` refuse the whole row, and the workspace
// would never be born: both are dropped, and the cut never splits a character in two.
function cleanAttributionValue(value: string): string {
    let cleaned = ''
    for (const char of value.trim()) {
        const code = char.codePointAt(0) ?? 0
        if (code < 0x20 || code === 0x7f || (code >= 0xd800 && code <= 0xdfff)) continue
        if (cleaned.length + char.length > ATTRIBUTION_VALUE_MAX) break
        cleaned += char
    }
    return cleaned.trim()
}

// The landing's own buttons send to the app with `utm_source=landing_hero_cta` and the like: a label of
// the button, not of what brought the visitor to the landing.
const LANDING_BUTTON_SOURCE = 'landing_'
const SIGN_IN_HOSTS: readonly string[] = ['accounts.google.com', 'appleid.apple.com']

// The page a sign-in comes back from is the referrer of the visit, never what brought it.
export function isSignInHost(host: string): boolean {
    return SIGN_IN_HOSTS.includes(host)
}

function namesNoSource(key: AttributionKey, value: string): boolean {
    if (key === 'utm_source') return value.startsWith(LANDING_BUTTON_SOURCE)
    return key === 'referrer_domain' && isSignInHost(value)
}

// Read by the browser, the server and Stripe's metadata alike, so a cookie or a row written before a
// value was ruled out reads clean too.
export function toAttribution(value: unknown): Attribution {
    if (!isRecord(value)) return {}
    const attribution: Attribution = {}
    for (const key of ATTRIBUTION_KEYS) {
        const field = value[key]
        const cleaned = typeof field === 'string' ? cleanAttributionValue(field) : ''
        if (cleaned && !namesNoSource(key, cleaned)) attribution[key] = cleaned
    }
    return attribution
}

// Read on both sides: the browser for the events, the server when the workspace is born.
export function parseAttribution(raw: string | null | undefined): Attribution {
    if (!raw) return {}
    try {
        return toAttribution(JSON.parse(raw))
    } catch {
        return {}
    }
}

// `last` is the first touch until a campaign brings the person back. Null when nothing is known.
export function attributionTouches(first: Attribution, last: Attribution): AttributionTouches | null {
    if (Object.keys(first).length === 0 && Object.keys(last).length === 0) return null
    return { first, last: Object.keys(last).length > 0 ? last : first }
}

export type PrefixedAttribution<P extends string> = { [K in AttributionKey as `${P}${K}`]?: string }

export function prefixedAttribution<P extends string>(prefix: P, attribution: Attribution): PrefixedAttribution<P> {
    return Object.fromEntries(Object.entries(attribution).map(([key, value]) => [`${prefix}${key}`, value])) as PrefixedAttribution<P>
}

// The shared payload of every server-side subscription lifecycle event, so any of them can be joined
// back to the workspace and the Stripe objects. `mrr` is in the currency it was billed in, not
// normalized: a rate hardcoded here would drift, so the split lives in the PostHog dashboard.
// A plan the mobile app's store bills carries no Stripe ids: `billing_provider` names the store, and
// `store_subscription_id` is the store's own id. Absent on the events from before, all of them Stripe's.
export type SubscriptionLifecycleProps = {
    plan: string
    workspace_id: number
    user_id?: string
    billing_provider?: BillingProviderProp
    stripe_customer_id?: string
    stripe_subscription_id?: string
    store_subscription_id?: string
    addons: Record<string, number>
    mrr: number
    currency: string
    billing_period: BillingPeriod
    trial_start?: string
    trial_end?: string
}

// The arm drawn for each dimension of the landing A/B test. The bag stays open because it follows
// `EXPERIMENT_VALUES`: typing it key by key would force this file to know the catalogue of running
// tests, which changes with every experiment.
export type ExperimentExposure = Record<string, string>

export type AppDownloadPlatform = 'mac' | 'windows' | 'linux' | 'ios' | 'android'
// Where the link sits: the web app's own dialog, or the install banner on a phone's browser.
type AppDownloadPlacement = 'web_app' | 'install_banner'

// A paying customer, or a trial whose end charges a card.
export type CancelFlowPhase = 'paid' | 'trial'

// `oauth` is a sign-in the app ran (Claude's "Get token", Codex's device code), `token` a Claude
// setup-token pasted by hand, `api_key` any provider billed per token.
export type AiConnectionMethod = 'oauth' | 'token' | 'api_key'
// The AI providers panel, or the sign-in again of a connection the provider turned away.
export type AiConnectionSurface = 'add_provider' | 'reconnect'
// `rejected` is the engine or the hub refusing the credential; the others fail in the browser,
// before anything is saved.
export type AiConnectionFailureReason = 'rejected' | 'invalid_token' | 'oauth_exchange_failed' | 'code_expired' | 'device_auth_failed' | 'start_failed'

export type AiConnectionProps = { provider: string; method: AiConnectionMethod; surface: AiConnectionSurface }

// `workspaces`: how many client workspaces the end of the trial bills.
export type WhiteLabelTrialProps = { organization_id: string; subscription_id: string; workspaces: number }

export interface AnalyticsEventMap {
    // The first touch rides every event as `ft_*`; this one adds the last.
    account_created: { method: SignupMethod } & PrefixedAttribution<'last_'>
    // The card form opening. The lifecycle events below come from the webhook, so this is the only
    // place an abandoned checkout leaves a trace. A trial started without a card never opens it,
    // and is not counted here.
    checkout_started: { plan: string; source: 'template_cta' | 'billing_dialog' | 'agent_share' | 'foreman' | 'pay_now' | 'ai_providers' | 'onboarding' }
    paywall_viewed: { trigger: string; addon_shown?: string; variant?: string }
    // A purchase through the mobile app's store, from the sheet opening to its outcome: the plan, an
    // option or credit. The subscription itself is reported by the hub, as `trial_started` and the rest.
    // `restored` is a purchase Restore purchases sent again and the hub tied to the workspace.
    store_purchase_started: StorePurchaseProps
    store_purchase_completed: StorePurchaseProps
    store_purchase_failed: StorePurchaseProps & { reason: string }
    store_purchase_cancelled: StorePurchaseProps
    store_purchase_restored: { provider: StoreProviderProp; surface?: string; outcome: string }
    // `origin` is where the trial was started: the app's are all cardless, whatever the test's arm.
    trial_started: SubscriptionLifecycleProps & { trial_type: TrialType; origin?: 'web' | 'ios' | 'android' }
    // The trial turning into the plan, before its first charge: read as a funnel into `trial_converted`
    // or `trial_payment_failed`. The counts are what the trial ran, taken before the coworkers its cap
    // switched off come back on, to see whether trials convert from the fourth coworker (RER-1054).
    // Absent when they could not be read.
    trial_ended: SubscriptionLifecycleProps & { active_coworkers?: number; switched_off_coworkers?: number }
    trial_converted: SubscriptionLifecycleProps
    trial_payment_failed: SubscriptionLifecycleProps & { invoice_id: string; amount_due: number }
    // A trial ended the second it began, because the card had already spent one elsewhere. Not a
    // fraud verdict: one person with one card and two workspaces lands here too, and is simply
    // billed from day one. The card fingerprint stays out of it, PostHog has no business holding it.
    trial_skipped_card_reused: SubscriptionLifecycleProps
    // The free trial of the white label (RER-1149), told apart from a workspace plan's: an organization
    // opened on it, paid its first invoice, cancelled before its end, or had its first invoice refused.
    white_label_trial_started: WhiteLabelTrialProps
    white_label_trial_converted: WhiteLabelTrialProps
    white_label_trial_canceled: WhiteLabelTrialProps
    white_label_trial_failed: WhiteLabelTrialProps
    // The way to it, from the landing to Stripe (RER-1272): the landing's click is a `cta_clicked` with
    // `cta_id` `white_label_start`, plus this one on the price card, the only one that carries the count
    // of workspaces picked. `created` on the form is an account born on the way to it.
    white_label_cta_clicked: { placement: 'pricing'; workspaces: number; locale: string }
    white_label_start_viewed: { account: 'signed_in' | 'created' }
    white_label_start_submitted: { workspaces: number; trial: boolean; logo: boolean; color: 'default' | 'picked' | 'none' }
    // A Checkout of the white label that expired unpaid. `organization_id` is an ended organization
    // renewing; without it, an agency that never opened one.
    white_label_checkout_abandoned: { checkout_session_id: string; workspaces: number; organization_id?: string }
    // The live console of rerun.build/white-label (RER-1733): a point picked beside it, and a page the
    // visitor opens inside it on their own (the first page and the ones a point asked for are left out).
    white_label_console_point_picked: { point: 'needsYou' | 'stepIn' | 'api' }
    white_label_console_page_opened: { page: string }
    // Its price (RER-1733): the count of workspaces changed by the slider, a stop or the +/- buttons, the
    // founders' call booked from it, and the contact link of the apps add-on.
    white_label_price_changed: { workspaces: number; input: 'slider' | 'stop' | 'plus' | 'minus' }
    white_label_call_clicked: { placement: 'pricing'; workspaces: number }
    white_label_addon_contact_clicked: { placement: 'pricing'; addon: 'apps' }
    // The earnings simulator of rerun.build/affiliates (RER-1729), sent when a slider is let go or a tab
    // or period changes, not at every step: what a would-be affiliate pictures bringing. `earned_cents`
    // is the commission shown, per month or per year as `interval` says.
    affiliate_simulator_changed: { offer: 'pro' | 'white_label'; interval: 'monthly' | 'yearly'; customers: number; agencies: number; workspaces: number; earned_cents: number }
    // A subscription that opens directly on `active`, without a trial. The trial path emits
    // `trial_started` then `trial_converted` instead.
    subscription_started: SubscriptionLifecycleProps
    // `cancellation_comment` is what the customer wrote in the cancel flow, `cancellation_feedback`
    // the reason it was filed under, `cancel_reason_check` whether it read as a reason at all, and
    // `cancel_comeback` the answer to "will you use Rerun again?".
    subscription_cancel_requested: SubscriptionLifecycleProps & {
        cancel_at?: string
        cancellation_reason?: string
        cancellation_feedback?: string
        cancellation_comment?: string
        cancel_comeback?: string
        cancel_reason_check?: string
    }
    subscription_cancelled: SubscriptionLifecycleProps & { cancellation_reason?: string; cancellation_feedback?: string; cancellation_comment?: string }

    // The in-app cancel flow, from the billing dialog. The cancellation itself is reported by the
    // webhook as `subscription_cancel_requested`; these say what happened on the way to it.
    cancel_flow_started: { phase: CancelFlowPhase }
    cancel_flow_abandoned: { phase: CancelFlowPhase; step: string }
    renewal_reminder_requested: { phase: CancelFlowPhase }
    retention_offer_shown: { phase: CancelFlowPhase; reason: string; offer: string }
    retention_offer_accepted: { phase: CancelFlowPhase; reason: string; offer: string }
    retention_offer_declined: { phase: CancelFlowPhase; reason: string; offer: string }
    invoice_paid: SubscriptionLifecycleProps & { invoice_id: string; amount_paid: number; billing_reason?: string }

    signup_started: { surface?: SignupSurface; in_app_browser?: string }
    signup_method_selected: { method: SignupMethod; in_app_browser?: string }
    // A provider sign-in that came back failed. Supabase sends these returns to `/`, not to
    // `/auth/callback`: `bad_oauth_state` is a state older than its five minutes.
    oauth_sign_in_failed: { code: string; provider: SignupMethod | null }
    // The mobile app asked Supabase for a fresh session and got something else. `refused` signs the person
    // out, `retried` keeps them in and asks again. Once per answer and per launch (RER-2106).
    session_refresh_failed: { outcome: 'refused' | 'retried'; status: number; code: string | null }
    signup_field_error: { field: string; error_type: string }
    email_verification_sent: Record<string, never>
    // A "Send code" by email that sent nothing, the counterpart of `phone_verification_failed`:
    // `reason` is the server's refusal, `captcha_failed` / `captcha_timeout` for a robot check that
    // turned the visitor away in the browser, `client_error` for what broke before the server answered.
    email_verification_failed: { reason: string; captcha_provider?: CaptchaProvider; captcha_code?: string; in_app_browser?: string; message?: string }
    // Cloudflare could not vouch for a visitor, who was handed the hCaptcha puzzle instead.
    // `turnstile_code` is Cloudflare's client error, or `script` when its script never loaded.
    captcha_puzzle_shown: { turnstile_reason?: string; turnstile_code?: string }
    captcha_puzzle_solved: Record<string, never>
    // `code` is the one typed in the form, `link` the button of the same email.
    email_verification_completed: { via: 'code' | 'link'; delay_seconds?: number }
    // The number asked once in the app, right after the first coworker of a trial. Viewed and
    // dismissed here, its code sent and verified under `phone_verification_*` with context `prompt`.
    // `ab_phone_copy` is the arm of the test on the prompt's sentence (`results` | `unblock`).
    phone_prompt_viewed: { ab_phone_copy: 'results' | 'unblock' }
    phone_prompt_dismissed: { ab_phone_copy: 'results' | 'unblock' }
    phone_verification_sent: { channel: 'sms' | 'whatsapp'; context: PhoneVerificationContext }
    phone_verification_completed: { channel: 'sms' | 'whatsapp'; context: PhoneVerificationContext }
    // A "Send by…" that sent nothing: `reason` is the server's refusal, or `captcha_timeout`,
    // `captcha_failed`, `client_error` for what broke before it answered. `country` is the one picked
    // in the form. Sent plus failed is every click.
    phone_verification_failed: { channel: 'sms' | 'whatsapp'; context: PhoneVerificationContext; reason: string; country: string; message?: string; captcha_provider?: CaptchaProvider; captcha_code?: string }
    // What Bird says became of a code once it left, from its verify.* webhook. `sent` and `delivered`
    // are per attempt, `undelivered` carries Bird's reason, `failed` means no code got out on any
    // channel, `verified` that the right one came back.
    phone_verification_delivery: { status: PhoneDeliveryStatus; channel?: string; reason?: string; country?: string; context?: string }
    signup_abandoned: { last_step: SignupStep; seconds_spent: number; surface?: SignupSurface; trigger: SignupAbandonTrigger }

    expert_invite_declined: ExpertProps
    // A visitor's request from a listed profile, for the owners of its organization.
    expert_hire_request_sent: { expert_id: string; organization_id: string }

    template_link_opened: { slug: string; has_space: boolean }
    template_import_completed: { slug: string; imported: number; failed: number }

    // Sending an agent to someone by link. `carries_*` is what will say, in a month, whether the
    // safe defaults held or whether everybody turns everything on.
    agent_share_created: { carries_memories: boolean; carries_database: boolean; carries_files: boolean; coworkers: number }
    agent_share_opened: { coworkers: number }
    // `inactive`: at least one landed switched off, the plan had no place left.
    agent_share_installed: { inactive: boolean; coworkers: number; failed: number }

    // Copying an agent inside its own Box. The two counts say what the copy carries that now runs
    // twice, which is what would make the feature a nuisance rather than a shortcut.
    agent_duplicated: { schedules: number; triggers: number }

    // What the visitor arrived with, read from the link that brought them: a template, a shared agent,
    // a prompt typed in the landing's hero composer, or nothing. Only on the welcome card, never on a
    // return with answers already parked.
    onboarding_started: { mode: 'foreman'; arrival: OnboardingArrival }
    onboarding_step_viewed: { step: string }
    // `via` is only on the plan step, which closes four ways: the plan card confirmed, a template
    // picked on its own card, coworkers hired off the starter pack, or the one coworker they
    // described instead of picking. `skipped` on the welcome page's site and team steps, `view` on its
    // step that picks the board or the classic view. `answer` is what the step was answered with (RER-1313):
    // the line of work picked or typed on `industry`, the role on the app's `role`; `industry` the bucket
    // that answer was filed under; `invites` the invitations sent on `team`.
    onboarding_step_completed: { step: string; via?: 'plan_card' | 'template' | 'starter_pack' | 'custom'; skipped?: boolean; view?: 'board' | 'simple'; answer?: string; industry?: string; invites?: number }
    // The welcome page handed over to the Chief of Staff. `engine` is false when they went in while
    // their machine had not answered yet.
    onboarding_completed: { engine: boolean }
    // The board's getting-started checklist. `completed` is server-side, the moment the thing exists;
    // `clicked` is the step handed to the Foreman, `skipped` one passed by someone who works alone,
    // never reported as completed. Kept apart from `onboarding_step_*`, the funnel's.
    getting_started_step_completed: { step: string }
    getting_started_step_clicked: { step: string }
    getting_started_step_skipped: { step: string }
    // The 3D board or the Simple view, picked by hand in the workspace menu.
    workspace_view_switched: { view: 'board' | 'simple' }
    // Days added to a running trial, and what earned them.
    trial_extended: { days: number; source: 'getting_started' | 'more_time'; step?: 'ai_provider' | 'work_tool' | 'invite' }
    // The logos ticked under the line of work: how many, and whether they changed the guess of the sector.
    onboarding_tools_answered: { count: number; changed: boolean }
    // Every answer to the plan card, a "Change something" included: the confirmed ones against the
    // others is how many rounds a plan takes. The starter pack answers it once, with `via` and the
    // slugs of the templates `picked` off its cards.
    onboarding_plan_answered: { confirmed: boolean; agents: number; via?: 'starter_pack' | 'custom'; picked?: string[]; from?: 'intake' | 'pack' }
    // The answer to the trial card, for a workspace whose plan was not already on when the plan
    // closed. `reason` is why it did not start: a card that already spent a trial, or the form closed.
    onboarding_checkout_answered: { ok: boolean; reason?: 'trial_refused' | 'dismissed' | 'pending' }
    // The build the app runs once the plan is confirmed. `error` is a build that threw before
    // returning anything; `failed` counts the agents that could not be created in a build that did.
    onboarding_team_built: { agents: number; failed: number; error: boolean }
    first_agent_created: { template: string }
    // Every coworker, sent by the hub where its row is created, so each path counts: web, mobile, the
    // Chief of Staff, the MCP. `first_agent_created` stays for the funnels that read it.
    coworker_created: { workspace_id: number; origin: CoworkerOrigin }
    agent_run_started: { agent_id: string }
    // A chat run that ended, captured by the hub when the engine reports it, so it counts whether or
    // not a tab was open: the lead's first run is started by the server. Activation is the first of
    // these for a person; `steps` is what tells a run that did the job from one that said hello.
    agent_run_completed: AgentRunProps
    // `error_type` is the engine's error code server-side. Budget errors are the client's, mid-run or
    // refused before a run existed ('budget_exhausted'), so the hub skips that code; the client also
    // reports a kickoff that failed ('kickoff_error', 'agent_gone').
    agent_run_failed: Partial<AgentRunProps> & { error_type: string }
    // The install an agent built by the foreman, other than the lead, waits on in its chat.
    agent_install_started: { agent_id: string }
    agent_install_skipped: { agent_id: string }

    connection_cta_clicked: { source: string }
    // The pop-in asking a workspace that runs on nothing of its own to connect its plan (RER-1053).
    // `show` is 1 the first time, 2 the one return; a pick goes out as `connection_cta_clicked` with
    // `source: 'plan_nudge_<plan>'` (`ios_plan_nudge_<plan>` on the phone), and whether it ended
    // connected as `ai_connection_connected`.
    plan_nudge_shown: { show: number; plans: string[] }
    plan_nudge_later: { show: number }
    // The desktop app's one-time offer to connect an AI plan it found signed in on this computer
    // (RER-1281). A pick goes out as `connection_cta_clicked` with `source: 'found_plans_<plan>'`.
    found_plans_shown: { plans: string[] }
    found_plans_later: { plans: string[] }
    // A message sent from one of the desktop app's small windows, which send no pageview of their own:
    // a question typed or dictated in Quick ask, a message in the coworker dock, an answer to a request
    // in the notch island.
    desktop_window_message_sent: { window: DesktopWindowProp; to: 'chief_of_staff' | 'coworker'; input?: 'typed' | 'voice' }
    // A workspace's own AI credential saved, which is what `connection_cta_clicked` cannot say. A
    // `reconnect` is the same connection signed in again, so a first connection is the first of
    // these for a person, or any with another surface.
    ai_connection_connected: AiConnectionProps
    // `error` is the message the user was shown, cut short.
    ai_connection_failed: AiConnectionProps & { reason: AiConnectionFailureReason; error?: string }
    ai_connection_disconnected: { provider: string }

    // One row per lifecycle email that actually left, so the funnel can be read against the sends
    // rather than against the Resend dashboard.
    lifecycle_email_sent: { sequence: string; category: string }

    // One per WhatsApp message that left (`sent`, accepted by Bird) or did not: `refused` before
    // leaving, `rejected` by Bird. `reason` is the refusal (`unverified`, `no_consent`…) or Bird's
    // error code. A visit the message brings back is the `$pageview` with `ref=whatsapp&wa=<key>`.
    whatsapp_message_sent: { template_key: string; category: 'marketing' | 'utility'; language: string; status: 'sent' | 'refused' | 'rejected'; reason?: string; workspace_id?: number }
    // What Bird later says became of a sent message, once per status.
    whatsapp_message_status: { template_key: string; status: 'delivered' | 'read' | 'failed' | 'rejected'; error_code?: string; meta_error_code?: string; workspace_id?: number }

    api_key_created: { type: 'read_only' | 'full' | 'custom' }

    // A section of a landing page, once per pageview, the first time half of it (or half of the screen)
    // shows. `order` is its rank on the page from 1, `page` the path without its locale.
    section_viewed: { section: string; order: number; page: string }
    // One stretch of that section on screen ending: scrolled away, tab hidden, page left. A section
    // seen twice sends two, so its time on screen is the sum over the pageview. `page` is the page it
    // was seen on: after a client-side navigation the event leaves once the URL already shows the next.
    section_left: { section: string; page: string; ms_visible: number }
    // Every call to action of the landing. `cta_id` names the button, `section` where it sits;
    // `destination` is the link without its query, so neither UTM nor a prompt rides along.
    cta_clicked: { cta_id: string; section: string | null; page: string; destination: string | null; label: string }
    // The free tools of the landing (RER-1622): every event names its `tool` (the page's slug) and carries sizes, ranges
    // and states, never what the visitor typed, pasted or dropped. `tool_used` is each tool's first real use, its other
    // properties its own (the tool's tracking module types them). A tool's other events follow this line.
    tool_used: { tool: string; [property: string]: string | number | boolean | null | readonly string[] }
    pdf2md_result: { tool: 'pdf-to-markdown'; file_type: string; size_bucket: string; pages_bucket: string; state: string }
    md2pdf_result: { tool: 'markdown-to-pdf'; input: string; size_bucket: string; pages_bucket: string; page_size: string; state: string; chars_left_out: boolean }
    tool_result_copied: { tool: 'ai-plan-calculator'; list: 'picks' | 'all' } | { tool: 'prompt-optimizer'; ai: string; mode: string; checks_passed: number; checks_total: number; version: 'original' | 'rewritten' }
    tool_generated: { tool: 'claude-prompt-generator'; ai: string; mode: string; source: 'starter' | 'typed' }
    tool_starter_clicked: { tool: 'claude-prompt-generator'; starter_id: string }
    tool_target_changed: { tool: 'claude-prompt-generator'; ai: string }
    tool_mode_changed: { tool: 'claude-prompt-generator'; mode: string }
    tool_copied: { tool: 'claude-prompt-generator'; ai: string; mode: string; part: 'prompt' | 'system' }
    tool_reset: { tool: 'claude-prompt-generator' }
    tool_template_link_clicked: { tool: 'claude-prompt-generator'; mode: string; starter_id: string | null }
    tool_example_loaded: { tool: 'prompt-optimizer'; mode: string }
    tool_option_changed: { tool: 'prompt-optimizer'; option: 'ai' | 'mode'; value: string }
    tool_link_clicked: { tool: 'prompt-optimizer'; target: 'prompt_generator' }
    tool_error_shown: { tool: 'prompt-optimizer'; error: 'empty' }
    tool_rewrite_requested: { tool: 'prompt-optimizer'; ai: string; mode: string; checks_passed: number; checks_total: number; length_range: string; has_input: boolean; rewrites_left: number }
    tool_rewrite_shown: { tool: 'prompt-optimizer'; ai: string; mode: string; checks_passed_before: number; checks_passed_after: number; checks_total: number; blanks_left: number; latency_range: string }
    tool_rewrite_blocked: { tool: 'prompt-optimizer'; reason: 'too_long' | 'visitor_cap' | 'daily_cap' }
    tool_rewrite_failed: { tool: 'prompt-optimizer'; reason: 'upstream' | 'network' }
    tool_tab_switched: { tool: 'prompt-optimizer'; tab: 'original' | 'rewritten' }
    tool_source_clicked: { tool: 'ai-plan-calculator'; list: 'picks' | 'all' }
    reminder_added: { tool: 'claude-limit-reset'; kind: 'calendar' | 'notification' }
    reminder_failed: { tool: 'claude-limit-reset'; reason: 'blocked' | 'unsupported' }

    // Exposure to the test, the first step of every funnel split by arm.
    experiment_viewed: ExperimentExposure
    // A link of the web app that opens the mobile app's store. The landing's are a `cta_clicked`.
    app_download_clicked: { platform: AppDownloadPlatform; placement: AppDownloadPlacement }
    // Emitted once per visit. Without it, "the field attracts nobody" cannot be told from "the field
    // attracts but does not convert", two opposite verdicts on the same variant.
    hero_composer_engaged: { via: 'typing' | 'suggestion' }
    // The playable workspace preview under the hero. `agent` is the tour board's tile id, stable
    // from one version to the next, not the displayed name.
    workspace_preview_agent_opened: { agent: string }
    workspace_preview_hitl_answered: { agent: string; kind: 'question' | 'permission' | 'approval' }
    workspace_preview_cta_clicked: { agent: string }
    workspace_preview_inbox_opened: Record<string, never>
    workspace_preview_foreman_opened: Record<string, never>
    workspace_preview_foreman_asked: { prompt: string }
    workspace_preview_foreman_tab: { tab: 'assistant' | 'routines' }

    // The nudge to a tab left in the background. `tab_nudge_shown` only fires once the title is
    // actually alternating, never on mount: it is the denominator, and the gap with
    // `tab_nudge_returned` is the number of tabs never reopened, which nothing else can count.
    tab_nudge_shown: { path: string; reduced_motion: boolean }
    // `away_seconds` is measured on the clock, not in ticks: timers of a hidden tab are clamped to
    // one minute after five minutes, so counting them would give nonsense.
    tab_nudge_returned: { away_seconds: number; nudge_index: number; bar_shown: boolean }
    // The negative signal: a bar closed by hand says something other than an ignored bar, so
    // auto-hiding emits nothing.
    tab_nudge_dismissed: { seconds_visible: number }

    // A template's lead magnet panel, on a phone that landed straight on the page. Its click goes
    // out in `cta_clicked` with `cta_id` `use_template` and `section` `lead_magnet`.
    template_lead_magnet_shown: { slug: string }
    template_lead_magnet_dismissed: { slug: string; seconds_visible: number }

    // Paid apps, LinkedIn Pro first. `allowance` says how the account got its slot: a paid one, the
    // workspace trial's, the subscriber's free week. Slack and Telegram have no slot, so none is sent. `app_trial_converted` reads the end of that week.
    // `restored_coworkers` and `restore_failures`: a number or profile connected again after a
    // disconnect, given back to the coworkers that held it (RER-734).
    // `workspace_id` so a connection reads against its workspace, the distinct_id being its owner's.
    app_connected: { workspace_id: number; app: string; allowance?: string; reconnect: boolean; restored_coworkers?: number; restore_failures?: number }
    app_slot_added: { app: string; trial_slot: boolean }
    // A lifetime workspace sent to Checkout for its first slot.
    app_slot_checkout: { app: string; trial: boolean }
    app_trial_started: { app: string }
    // Slack: the configuration token of the workspace's Slack saved, and a coworker's app created
    // there, before anyone allowed it.
    app_slack_token_saved: { replaced: boolean }
    app_slack_coworker_added: Record<string, never>
    app_trial_converted: { app: string; outcome: 'charged' | 'declined' | 'nothing_to_charge' }
    // An account that just went past its recommended pace for an action: how often, and on what.
    app_quota_hit: { app: string; action: string }
    // One provider event and the coworkers it woke, zero included.
    app_event_fired: { app: string; event: string; woken: number }
    // The screening read a text a coworker read from outside as an order planted for it: its passages
    // were withheld from the model (`tool`) or the run it would have started was held (`trigger`).
    security_content_withheld: { kind: 'tool' | 'trigger'; source: string; confidence: number }
    // The mobile app read a hub answer only once it had left out what it could not read: the call, and
    // how many items or fields went, once per call for as long as the app runs. A hub change a shipped
    // build does not know shows here first.
    api_answer_salvaged: { call: string; dropped: number }
    // A voice call from the mobile app, once it hangs up: how long it lasted, how many turns the caller
    // spoke, and the median wait from the end of their sentence to the first sound of the answer, the
    // latency people feel (null when no answer was heard). `voice`: ElevenLabs or the phone's own.
    // `browser`: a call of the web or desktop app read by the browser's own voice. `mic_failures`: how many
    // times the phone's microphone failed to open or dropped, told by the mobile app only.
    call_ended: { seconds: number; turns: number; median_reply_ms: number | null; mic_failures?: number; voice: 'hub' | 'phone' | 'browser'; foreman: boolean }
    // A sentence ElevenLabs read out loud for the hub, once it streamed to its end: what the voice costs,
    // which bills by the character. `source`: a call, a reply read on demand or by itself, a voice tried
    // in the settings, the REST API's call; `unknown` from an app build too old to say.
    voice_synthesized: { characters: number; source: SpeechSource; voice: string; model: string; call_id: string | null }
}

export const SPEECH_SOURCES = ['call', 'read', 'auto_read', 'preview', 'api', 'unknown'] as const
export type SpeechSource = (typeof SPEECH_SOURCES)[number]

export type EventName = keyof AnalyticsEventMap

// The PostHog group every event of a workspace belongs to, keyed by the workspace id.
export const WORKSPACE_GROUP = 'workspace'

export type OnboardingProfile = { onboarding_sector?: string; onboarding_industry?: string; onboarding_role?: string; onboarding_invites?: number }

// The onboarding's answers as they are set on the person and on the workspace group. A question not
// answered leaves its key out, so it never clears an answer given before.
export function onboardingProfile(answers: { sector?: string | null; industry?: string | null; role?: string | null; invites?: number }): OnboardingProfile {
    const profile: OnboardingProfile = {}
    if (answers.sector) profile.onboarding_sector = answers.sector
    if (answers.industry) profile.onboarding_industry = answers.industry
    if (answers.role) profile.onboarding_role = answers.role
    if (answers.invites !== undefined) profile.onboarding_invites = answers.invites
    return profile
}
