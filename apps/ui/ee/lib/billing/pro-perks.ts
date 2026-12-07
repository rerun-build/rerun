import { CoinsIcon, CpuIcon, UserPlus, type LucideIcon } from '@/lib/icons'

// The rows of the comparison and of the notice read their words from the language pack, by id.
export type ProPerk = { id: 'credits' | 'coworkers' | 'team'; icon: LucideIcon }

// What paying changes, against what the trial gives. Models are not one of them: a trial runs every one.
export const PRO_PERKS: ProPerk[] = [
    { id: 'credits', icon: CoinsIcon },
    { id: 'coworkers', icon: CpuIcon },
    { id: 'team', icon: UserPlus },
]

export const NOTICE_PERKS = PRO_PERKS.slice(0, 3)
