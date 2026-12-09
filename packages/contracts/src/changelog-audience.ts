export const CHANGELOG_AUDIENCES = ['rerun', 'white_label', 'both'] as const

export type ChangelogAudience = (typeof CHANGELOG_AUDIENCES)[number]

// The Rerun app and the public /changelog page.
export const RERUN_SIDE: ChangelogAudience[] = ['rerun', 'both']
// The console of a white label organization.
export const WHITE_LABEL_SIDE: ChangelogAudience[] = ['white_label', 'both']

export const isChangelogAudience = (value: string): value is ChangelogAudience => (CHANGELOG_AUDIENCES as readonly string[]).includes(value)
