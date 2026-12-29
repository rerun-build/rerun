import type { CoworkerEmailSettings } from '@/lib/email/coworker-senders'

export type CoworkerEmailViewProps = {
    name: string
    email: CoworkerEmailSettings
    onChange: (next: CoworkerEmailSettings) => void
    onNewAddress: () => void
    // The workspace's admin turned mail off for every coworker: nothing here can turn it back on.
    workspaceReceives: boolean
    manageReason?: string
}
