import { cornerCardSnoozeUntil } from '@/lib/corner-card-snooze'
import { readLocalFlag, readLocalValue, setLocalFlag, setLocalValue } from '@/lib/local-flag'

const JOINED_KEY = 'rerun_discord_card_joined'
const AWAY_UNTIL_KEY = 'rerun_discord_card_until'
// Before RER-1439 the cross and "Join" both set this flag, for good.
const LEGACY_CLOSED_KEY = 'rerun_discord_card_closed'

// Joined, it never comes back; closed, it comes back once its snooze is over. A card closed before the
// snooze existed counts as closed the first time it is read.
export function discordCardAway(now: Date): boolean {
    if (readLocalFlag(JOINED_KEY)) return true
    const until = readLocalValue(AWAY_UNTIL_KEY)
    if (until !== null) return Date.parse(until) > now.getTime()
    if (!readLocalFlag(LEGACY_CLOSED_KEY)) return false
    closeDiscordCard(now)
    return true
}

export function closeDiscordCard(now: Date) {
    setLocalValue(AWAY_UNTIL_KEY, cornerCardSnoozeUntil(now))
}

export function joinDiscordCard() {
    setLocalFlag(JOINED_KEY)
}
