import type { CoworkerEmailSettings } from '@/lib/email/coworker-senders'

export type CoworkerEmailViewProps = {
    name: string
    email: CoworkerEmailSettings
    onChange: (next: CoworkerEmailSettings) => void
    manageReason?: string
}
