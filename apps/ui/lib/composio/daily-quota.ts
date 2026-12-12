// Google counts a daily quota per Google Cloud project, and resets it at midnight Pacific time. Through
// Composio's own Google app that project is shared by every Composio customer, so YouTube runs out of
// it most afternoons whoever the caller is (RER-1064). Only YouTube's `quotaExceeded` is daily: Calendar
// gives the same reason for a per-user limit that resets on no schedule.
export function isDailyQuotaError(text: string): boolean {
    return /youtube\.quota|\bdailyLimitExceeded\b|limit '[^']*per day'/.test(text)
}

function hoursUntilPacificMidnight(now: Date): number {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(now)
    const part = (type: 'hour' | 'minute') => Number(parts.find(p => p.type === type)?.value ?? 0)
    return Math.max(1, Math.round((24 * 60 - (part('hour') * 60 + part('minute'))) / 60))
}

export function quotaUsedUpMessage(name: string, now = new Date()): string {
    return `${name}'s daily API quota is used up. It resets at midnight Pacific time, in about ${hoursUntilPacificMidnight(now)} h. Do not call ${name} again before then: tell the user, and offer to do it after the reset.`
}
