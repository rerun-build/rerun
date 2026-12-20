'use client'

import type { WorkspaceInviteRow, WorkspaceMember } from '@/app/api/_actions/members.actions'
import type { BoxScope } from '@/app/api/_auth/box-scope'
import { useBrand } from '@/components/brand/BrandProvider'
import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { CopyLine } from '@/components/dialogs/CopyLine'
import { asIs, personLabel } from '@/components/dialogs/access-person'
import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { useGivableRole } from '@/components/settings/roles/useGivableRole'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DeepBand, ON_DEEP_BAND } from '@/components/ui/shader-band'
import { useCan } from '@/hooks/useCan'
import type { AuthorProfile } from '@/lib/chat/message-author'
import { BoxIcon, Loader2Icon, LockIcon, UserCogIcon, UserPlus } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { EMAIL_SHAPE, exampleEmailDomain } from '@rerun/contracts'
import { formatList } from '@rerun/i18n/format'
import { CardAvatar } from '@rerun/ui/chat'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { GlassStatus } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

// The fields stay white on the band in both themes: the kit's dark styles would make them see-through.
// The kit's select forces its own height (`data-[size=default]:h-8`), so the band sets it back to 40 px.
const BAND_FIELD = `h-10 data-[size=default]:h-10 rounded-xl border-white/0 bg-none shadow-none ${ON_DEEP_BAND}`
const FACES = 5

export type WorkspaceInviteBandProps = {
    loading: boolean
    members: WorkspaceMember[]
    invites: WorkspaceInviteRow[]
    roles: Role[]
    // Null when the workspace has no cap, the case of every trial and paid plan.
    maxSeats: number | null
    inviteLink: { email: string; url: string } | null
    profileOf: (userId: string) => AuthorProfile | null
    // Resolves true once the invitation is out, so the field can be cleared.
    onInvite: (email: string, boxScope: BoxScope, roleId: string | undefined) => Promise<boolean>
}

/**
 * Inviting comes first on the Members page, on the brand's band: a title that reads alone, the address
 * and the button, then the role and the Boxes as two fields of one size; the team and its next seat on
 * the right when there is room. The form folds on the width of the page, not of the screen.
 */
export function WorkspaceInviteBand(props: WorkspaceInviteBandProps) {
    const t = useTranslations('dialogs.members')
    const locale = useLocale()
    const canInvite = useCan('members.invite')
    const { loading, members, roles, invites, maxSeats, profileOf } = props
    const admins = members.filter(member => roles.find(role => role.id === member.roleId)?.kind === 'admin')

    if (!loading && !canInvite) {
        const names = admins.map(member => personLabel(profileOf(member.userId), member.email).title)
        return (
            <PanelList>
                <PanelRow icon={LockIcon} title={t('invite.adminsOnly')} description={names.length ? t('invite.askAdmins', { admins: formatList(names, locale, 'disjunction') }) : undefined} />
            </PanelList>
        )
    }

    const seatsFull = !loading && maxSeats != null && members.length + invites.length >= maxSeats
    return (
        <DeepBand className="@container">
            <div className="relative grid gap-5 p-5 @2xl:grid-cols-[minmax(0,1fr)_13rem] @2xl:p-7">
                <div className="grid min-w-0 content-start gap-5">
                    <div>
                        <h2 className="text-2xl leading-[1.1] font-bold tracking-tight text-balance @lg:text-3xl">{t('invite.bandTitle')}</h2>
                        <p className="mt-2 text-sm text-pretty text-white/80">{seatsFull ? (maxSeats === 1 ? t('seatsFullOne') : t('seatsFull', { count: maxSeats })) : t('invite.bandDescription')}</p>
                    </div>
                    {!seatsFull && <InviteForm {...props} />}
                </div>
                <TeamFaces members={members} pending={invites.length} profileOf={profileOf} />
            </div>
        </DeepBand>
    )
}

function InviteForm({ loading, roles, inviteLink, onInvite }: WorkspaceInviteBandProps) {
    const t = useTranslations('dialogs.members')
    const roleCopy = useRoleCopy()
    const exampleDomain = exampleEmailDomain(useBrand())
    const { givable } = useGivableRole(roles)
    const [draft, setDraft] = useState('')
    const [roleId, setRoleId] = useState<string | undefined>(undefined)
    const [boxScope, setBoxScope] = useState<BoxScope>('all')
    const [inviting, setInviting] = useState(false)
    // Member when the viewer may give it, the first role they may give otherwise.
    const inviteRoleId = roleId ?? [roles.find(role => role.defaultKey === 'member'), ...roles].find(role => role && !givable(role))?.id
    const inviteRole = roles.find(role => role.id === inviteRoleId)
    const email = draft.trim().toLowerCase()
    const ready = !loading && EMAIL_SHAPE.test(email) && !inviting

    const invite = async () => {
        if (!ready) return
        setInviting(true)
        const sent = await onInvite(email, boxScope, inviteRoleId)
        setInviting(false)
        if (sent) setDraft('')
    }

    return (
        <div className="grid gap-2.5">
            <div className="grid gap-2">
                <div className="flex flex-col gap-2 @md:flex-row">
                    <Input
                        type="email"
                        aria-label={t('invite.emailLabel')}
                        placeholder={t('invite.emailPlaceholder', { domain: exampleDomain })}
                        value={draft}
                        onChange={event => setDraft(event.target.value)}
                        onKeyDown={event => {
                            if (event.key === 'Enter') {
                                event.preventDefault()
                                void invite()
                            }
                        }}
                        className={cn(BAND_FIELD, 'min-w-0 flex-1 placeholder:text-deep-band/45')}
                    />
                    <Button onClick={invite} disabled={!ready} className="order-last h-10 rounded-xl bg-deep-band px-5 text-white ring-1 ring-white/30 hover:bg-deep-band/85 disabled:opacity-60 @md:order-none">
                        {inviting ? <Loader2Icon className="animate-spin" /> : <UserPlus className="size-4" />}
                        {t('invite.submit')}
                    </Button>
                </div>
                <div className="grid gap-2 @sm:grid-cols-2">
                    <Select value={inviteRoleId ?? ''} onValueChange={setRoleId}>
                        <SelectTrigger aria-label={t('invite.role')} className={cn(BAND_FIELD, 'w-full px-2.5')}>
                            <span className="flex min-w-0 items-center gap-1.5">
                                <UserCogIcon className="size-3.5 shrink-0 opacity-60" />
                                <SelectValue>{inviteRole ? roleCopy.name(inviteRole) : null}</SelectValue>
                            </span>
                        </SelectTrigger>
                        <SelectContent position="popper" align="start" className={OPTION_LIST_CLASS}>
                            {roles.map(role => (
                                <SelectItem key={role.id} value={role.id} disabled={!!givable(role)}>
                                    <OptionWithDescription label={roleCopy.name(role)} description={roleCopy.summary(role)} />
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select value={boxScope} onValueChange={value => setBoxScope(value as BoxScope)}>
                        <SelectTrigger aria-label={t('invite.boxes')} className={cn(BAND_FIELD, 'w-full px-2.5')}>
                            <span className="flex min-w-0 items-center gap-1.5">
                                <BoxIcon className="size-3.5 shrink-0 opacity-60" />
                                <SelectValue>{t(`scope.${boxScope}.label`)}</SelectValue>
                            </span>
                        </SelectTrigger>
                        <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                            <SelectItem value="all">
                                <OptionWithDescription label={t('scope.all.label')} description={t('scope.all.description')} />
                            </SelectItem>
                            <SelectItem value="assigned">
                                <OptionWithDescription label={t('scope.assigned.label')} description={t('scope.assigned.description')} />
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
            <Appear preset="collapse" show={!!inviteLink} initial={false}>
                {inviteLink && (
                    <div className="flex flex-col gap-1.5 pt-1">
                        <p className="dark flex items-center gap-1.5 text-xs text-white">
                            <GlassStatus size="xs" />
                            {t('invite.linkHint', { email: inviteLink.email })}
                        </p>
                        <CopyLine value={inviteLink.url} label={t('invite.copyLink')} className="[&_button]:border-white/0 [&_button]:bg-white [&_button]:text-deep-band [&_code]:border-white/20 [&_code]:bg-black/20 [&_code]:text-white" />
                    </div>
                )}
            </Appear>
        </div>
    )
}

// The team on the band: who is in, and the empty seat the next person takes.
function TeamFaces({ members, pending, profileOf }: { members: WorkspaceMember[]; pending: number; profileOf: (userId: string) => AuthorProfile | null }) {
    const t = useTranslations('dialogs.members')
    return (
        <div aria-hidden className="pointer-events-none hidden content-center justify-items-center gap-3 @2xl:grid">
            <div className="grid grid-cols-3 gap-2">
                {members.slice(0, FACES).map((member, index) => {
                    const profile = profileOf(member.userId)
                    return (
                        <Appear key={member.userId} preset="pop" delay={staggerDelay(index)}>
                            <span className="block rounded-full bg-white ring-2 ring-white/40">
                                <CardAvatar src={profile?.photo} fileUrl={asIs} name={personLabel(profile, member.email).title} className="size-12 rounded-full text-sm" />
                            </span>
                        </Appear>
                    )
                })}
                <Appear preset="pop" delay={staggerDelay(FACES)}>
                    <span className="flex size-12 items-center justify-center rounded-full border-2 border-dashed border-white/60 bg-white/10 backdrop-blur-md">
                        <UserPlus className="size-5" />
                    </span>
                </Appear>
            </div>
            <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold whitespace-nowrap ring-1 ring-white/25 backdrop-blur-md">{t('invite.team', { people: members.length, pending })}</span>
        </div>
    )
}
