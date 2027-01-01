'use client'

import { track } from '@rerun/analytics/client'
import { formatList } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { CopyLine } from '@/components/dialogs/CopyLine'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'

import { useHeldBy } from '../frame/WriteGuard'
import { isEmail } from '../input'
import { LimitNote } from '../page/LimitNote'
import type { ConsoleResult, InviteAnswer, OrganizationRole, WriteBlock } from '../types'
import { calledName, type TeamInvite, type Teammate } from './people'
import { RoleSelect } from './RoleSelect'

export type InviteTeammate = (email: string, role: OrganizationRole) => Promise<ConsoleResult<InviteAnswer>>

type InviteLineProps = { people: Teammate[]; invites: TeamInvite[]; block: WriteBlock | null; onInvite: InviteTeammate }

// An email, a role, Invite. A Member keeps the button: it unfolds who to ask.
export function InviteLine({ people, invites, block, onInvite }: InviteLineProps) {
    const t = useTranslations('organization')
    const locale = useLocale()
    const errorText = useErrorText()
    const { allow } = useHeldBy(block)
    const [draft, setDraft] = useState('')
    const [role, setRole] = useState<OrganizationRole>('admin')
    const [sending, setSending] = useState(false)
    const [problem, setProblem] = useState<string | null>(null)
    const [asksAdmin, setAsksAdmin] = useState(false)
    const [link, setLink] = useState<{ email: string; url: string } | null>(null)
    const admins = people.filter(person => person.role === 'owner').map(person => calledName(person, t('people.unknown')))

    const problemOf = (email: string) => {
        if (!isEmail(email)) return t('team.invite.invalid')
        const listed = people.find(person => person.email?.toLowerCase() === email)
        if (listed?.isSelf) return t('team.invite.own')
        return listed || invites.some(invite => invite.email === email) ? t('team.invite.twice') : null
    }

    const invite = async () => {
        const email = draft.trim().toLowerCase()
        if (!email || sending) return
        const refusal = problemOf(email)
        setProblem(refusal)
        if (refusal) return
        setSending(true)
        setLink(null)
        const result = await onInvite(email, role)
        setSending(false)
        if (!result.ok) return setProblem(errorText(result))
        setDraft('')
        if (result.inviteUrl) setLink({ email, url: result.inviteUrl })
        else toast.success(t('team.invite.sent', { email }))
    }

    const submit = (event: FormEvent) => {
        event.preventDefault()
        if (block !== 'ownerOnly') return allow(() => void invite())()
        if (!asksAdmin) track('console_blocked_note_shown', { reason: 'admin_only', page: 'team' })
        setAsksAdmin(true)
    }

    return (
        <div className="space-y-2">
            <form noValidate className="flex flex-wrap gap-2" onSubmit={submit}>
                <Input
                    id="invite-email"
                    type="email"
                    autoComplete="off"
                    aria-label={t('team.invite.email')}
                    placeholder={t('team.invite.placeholder')}
                    aria-invalid={!!problem}
                    value={draft}
                    onChange={event => {
                        setDraft(event.target.value)
                        setProblem(null)
                    }}
                    className="min-w-0 flex-1 basis-full sm:basis-48"
                />
                <div className="flex flex-1 gap-2 sm:flex-none">
                    <div className="flex-1 sm:flex-none [&>button]:w-full">
                        <RoleSelect role={role} onRole={setRole} label={t('invite.role')} />
                    </div>
                    <Button type="submit" variant="secondary" className="h-9" loading={sending}>
                        {t('team.invite.submit')}
                    </Button>
                </div>
            </form>
            <AnimatedSize>
                <AnimatePresence initial={false} mode="popLayout">
                    {problem && (
                        <motion.p key={problem} {...MOTION.fade} role="alert" className="pt-0.5 text-xs text-pretty text-destructive">
                            {problem}
                        </motion.p>
                    )}
                    {link && (
                        <motion.div key={link.url} {...MOTION.fade} className="space-y-2 pt-1">
                            <p className="text-sm text-muted-foreground">{t('invite.linkHint', { email: link.email })}</p>
                            <CopyLine value={link.url} label={t('invite.copyLink')} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </AnimatedSize>
            <LimitNote shown={asksAdmin} title={t('team.memberNote.title')} line={admins.length > 0 ? t('team.memberNote.line', { admins: formatList(admins, locale, 'disjunction') }) : t('held.askAnAdmin')} />
        </div>
    )
}
