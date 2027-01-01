'use client'

import { ExpertLinkLogo, useExpertLinkLabel } from '@rerun/ui/experts'
import { EXPERT_PROFILE_LIMITS, expertLinkOf } from '@rerun/ui/experts/profile'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LinkIcon, PlusIcon, XIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'

import { SectionWindow, type SectionProps } from './SectionWindow'

type Row = { id: string; value: string }

const rowOf = (value: string): Row => ({ id: randomUuid(), value })
const isPending = ({ value }: Row) => value.trim() !== '' && !expertLinkOf(value)

// One list for every link: each row shows the logo its address gives, so a pasted channel is recognized at once.
export function LinksWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert.links')
    const labelOf = useExpertLinkLabel()
    const [rows, setRows] = useState(() => (profile.links.length > 0 ? profile.links : ['']).map(rowOf))
    const update = (id: string, value: string) => setRows(current => current.map(row => (row.id === id ? { id, value } : row)))
    const submit = () => save({ links: rows.map(row => row.value.trim()).filter(Boolean) })
    return (
        <SectionWindow {...frame} icon={LinkIcon} title={t('title')} description={t('description')} ready={!rows.some(isPending)} onSubmit={submit}>
            <AnimatedList as="ul" appearOnMount={false} className="flex flex-col gap-2">
                {rows.map(row => {
                    const link = expertLinkOf(row.value)
                    return (
                        <AnimatedListItem as="li" key={row.id} className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted ring-1 ring-border">
                                    <ExpertLinkLogo link={link} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <Input aria-label={link ? labelOf(link) : t('placeholder')} aria-invalid={isPending(row) || undefined} inputMode="url" autoComplete="off" maxLength={EXPERT_PROFILE_LIMITS.link} placeholder={t('placeholder')} value={row.value} onChange={event => update(row.id, event.target.value)} />
                                </div>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('remove')} className="shrink-0 rounded-full text-muted-foreground" onClick={() => setRows(current => current.filter(({ id }) => id !== row.id))}>
                                    <XIcon />
                                </Button>
                            </div>
                            {isPending(row) && <p className="ps-11 text-xs text-muted-foreground">{t('pending')}</p>}
                        </AnimatedListItem>
                    )
                })}
            </AnimatedList>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {rows.length < EXPERT_PROFILE_LIMITS.links && (
                    <Button type="button" variant="outline" onClick={() => setRows(current => [...current, rowOf('')])}>
                        <PlusIcon className="size-4" />
                        {t('add')}
                    </Button>
                )}
                <span className="text-xs text-muted-foreground">{t('max', { max: EXPERT_PROFILE_LIMITS.links })}</span>
            </div>
        </SectionWindow>
    )
}
