// A self-hosted install sends from its own verified domain: RESEND_FROM, RESEND_MARKETING_FROM
// and RESEND_REPLY_TO. Until they are set, Resend's shared test sender, which only
// delivers to the address of the Resend account itself.
const RESEND_TEST_SENDER = 'Rerun <onboarding@resend.dev>'

export const DEFAULT_SENDERS: { transactional: string; marketing: string; replyTo: string | undefined } = {
    transactional: RESEND_TEST_SENDER,
    marketing: RESEND_TEST_SENDER,
    replyTo: undefined,
}

// WhatsApp templates name the number they are sent from, a number of the install's own WhatsApp
// Business Account: BIRD_WHATSAPP_FROM.
export const DEFAULT_WHATSAPP_FROM: string | null = null

// The email domains of the people who run the install, kept out of its marketing. None by default.
export const TEAM_EMAIL_DOMAINS: readonly string[] = []

// The person who writes the founder's note of a trial, by language: none on a self-hosted install.
export const FOUNDER_SENDER: { address: string; names: { en: string } & Partial<Record<string, string>> } | null = null
