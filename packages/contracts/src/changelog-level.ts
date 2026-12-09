// How loud an entry is: a highlight is announced in the app, an improvement and a fix only show on the
// public /changelog page, in the lists under their week.
export const CHANGELOG_LEVELS = ['highlight', 'improvement', 'fix'] as const

export type ChangelogLevel = (typeof CHANGELOG_LEVELS)[number]

export const isChangelogLevel = (value: string): value is ChangelogLevel => (CHANGELOG_LEVELS as readonly string[]).includes(value)
