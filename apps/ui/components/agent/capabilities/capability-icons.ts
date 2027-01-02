import { ActivityIcon, AudioWaveformIcon, BellIcon, BlocksIcon, BrainIcon, CalendarClockIcon, CardsIcon, CircleCheckIcon, CoinsIcon, CompassIcon, DatabaseIcon, EyeIcon, FolderIcon, GaugeIcon, GlobeIcon, ImageIcon, KeyIcon, LayersIcon, LockIcon, type LucideIcon, MessageCircleQuestionIcon, MonitorIcon, QuickReplyIcon, TerminalIcon, UserPlus, UsersIcon, WandSparklesIcon, WebhookIcon, WorkflowIcon } from '@/lib/icons'

// The families the app has a name, a text and an icon for. One a newer engine adds shows its own words.
export const CAPABILITY_ICONS = {
    filesystem: FolderIcon,
    shared: FolderIcon,
    db: DatabaseIcon,
    sharedDb: DatabaseIcon,
    web: GlobeIcon,
    browser: CompassIcon,
    logins: KeyIcon,
    hub: BlocksIcon,
    paidData: CoinsIcon,
    shell: TerminalIcon,
    computer: MonitorIcon,
    remoteComputers: MonitorIcon,
    schedule: CalendarClockIcon,
    trigger: WebhookIcon,
    callAgent: UsersIcon,
    team: ActivityIcon,
    delegate: WorkflowIcon,
    createAgent: UserPlus,
    memory: BrainIcon,
    brain: EyeIcon,
    skills: LayersIcon,
    self: WandSparklesIcon,
    vision: ImageIcon,
    sound: AudioWaveformIcon,
    askUser: MessageCircleQuestionIcon,
    requestApproval: CircleCheckIcon,
    requestSecret: LockIcon,
    notify: BellIcon,
    suggestService: BlocksIcon,
    cards: CardsIcon,
    quickReplies: QuickReplyIcon,
    aiProviders: GaugeIcon,
} satisfies Record<string, LucideIcon>

type CapabilityFamily = keyof typeof CAPABILITY_ICONS

export function isCapabilityFamily(family: string): family is CapabilityFamily {
    return Object.hasOwn(CAPABILITY_ICONS, family)
}
