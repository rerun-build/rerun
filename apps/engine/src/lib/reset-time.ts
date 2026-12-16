// How the engine writes the hour a spent plan comes back, in the sentences the chat reads
// (`describeSubscriptionLimit`): "Nov 30, 2:53 PM UTC", the way the providers write it themselves.
const RESET_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' })

export function formatResetTime(date: Date): string {
    return RESET_FORMAT.format(date)
}
