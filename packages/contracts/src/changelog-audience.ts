export const CHANGELOG_AUDIENCES = ['rerun', 'white_label', 'both', 'mobile'] as const

export type ChangelogAudience = (typeof CHANGELOG_AUDIENCES)[number]

// The Rerun web app.
export const RERUN_SIDE: ChangelogAudience[] = ['rerun', 'both']
// The console of a white label organization.
export const WHITE_LABEL_SIDE: ChangelogAudience[] = ['white_label', 'both']
// The What's new sheet of the mobile app.
export const MOBILE_SIDE: ChangelogAudience[] = ['mobile']
// The public /changelog page: everything Rerun ships, never what is meant for organizations.
export const PUBLIC_SIDE: ChangelogAudience[] = [...RERUN_SIDE, ...MOBILE_SIDE]

export const isChangelogAudience = (value: string): value is ChangelogAudience => (CHANGELOG_AUDIENCES as readonly string[]).includes(value)
