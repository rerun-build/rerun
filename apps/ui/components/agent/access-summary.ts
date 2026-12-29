import type { BoxAccess } from '@/lib/board/box-access'
import type { useTranslations } from 'next-intl'

type AccessSummaryInput = {
    isAdmin: boolean
    visibility: string | null | undefined
    access: BoxAccess
    // Rows of `space_members` on the Box. Only an admin reads every row, so a member's count would
    // be their own row at most: it is never shown to them.
    grantCount: number
    boxName: string
}

type AccessSummaryTranslator = ReturnType<typeof useTranslations<'agent.accessSummary'>>

function ownLevel(access: BoxAccess, t: AccessSummaryTranslator): string {
    return access === 'manage' ? t('youManage') : t('youCanUse')
}

export function coworkerAccessSummary({ isAdmin, visibility, access, grantCount, boxName }: AccessSummaryInput, t: AccessSummaryTranslator): string {
    if ((visibility ?? 'workspace') === 'workspace') return t('everyone')
    if (!isAdmin) return ownLevel(access, t)
    if (grantCount === 0) return t('adminsOnly')
    return t('peopleViaBox', { count: grantCount, box: boxName })
}
