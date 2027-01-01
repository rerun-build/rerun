'use client'

import { ExpertAvailability, ExpertLinkButtons, ExpertProjects, ExpertVideo, useExpertLabels, useExpertLinkLabel } from '@rerun/ui/experts'
import { badgeFromType, badgeTone } from '@rerun/ui/experts/options'
import { EXPERT_PROFILE_LIMITS, expertLinkOf, type ExpertProject } from '@rerun/ui/experts/profile'
import { Markdown, WITHOUT_IMAGES } from '@rerun/ui/markdown'
import { MOTION } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { CalendarIcon, ImageIcon, MapPinIcon, PencilIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WHITE_CARD } from '../page/ConsolePage'
import { SquareLogo } from '../SquareLogo'
import { Block, Chips, Editable, EmptyLine, ExpertMark, type Press } from './profile-parts'
import type { ExpertSection } from './sections'

type ProfileEdit = {
    section: (section: Exclude<ExpertSection, 'project'>) => Press
    // Without a project, a new one.
    project: (project?: ExpertProject) => Press
}

const ON_PICTURE = 'rounded-full border-white/30 bg-black/40 text-white backdrop-blur-md hover:bg-black/60 hover:text-white dark:border-white/30 dark:bg-black/40 dark:hover:bg-black/60'

// The profile as the Experts page shows it. With `edit`, each section carries what opens its window and says what
// to add while it is empty; without, it is exactly what a client sees.
export function ProfileView({ profile, live, edit }: { profile: ExpertProfile; live: boolean; edit?: ProfileEdit }) {
    const t = useTranslations('organization.expert')
    const labels = useExpertLabels()
    const bookLabel = useExpertLinkLabel()
    const links = profile.links.map(expertLinkOf).filter(link => link !== null)
    const booking = links.find(link => link.kind === 'booking')
    const buttons = links.filter(link => link !== booking)
    const badge = badgeFromType(profile.type)
    return (
        <article className={cn(WHITE_CARD, 'overflow-hidden')}>
            <div className="relative h-40 bg-muted sm:h-56">
                <AnimatePresence initial={false}>
                    <motion.img key={profile.coverUrl} {...MOTION.fade} src={profile.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />
                </AnimatePresence>
                {edit && (
                    <Button type="button" variant="outline" size="sm" onClick={edit.section('cover')} className={cn('absolute end-3 top-3', ON_PICTURE)}>
                        <ImageIcon className="size-4" />
                        {t('cover.title')}
                    </Button>
                )}
            </div>

            <div className="px-4 pb-6 sm:px-8 sm:pb-8">
                <Editable section={t('intro.title')} onEdit={edit?.section('intro')} className="-mx-3 px-3 pb-3">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                        <SquareLogo name={profile.name} iconUrl={profile.logoUrl} className="relative -mt-12 size-24 rounded-2xl text-3xl ring-4 ring-background sm:-mt-14 sm:size-28" />
                        <ExpertMark live={live} editing={!!edit} plan={profile.plan} />
                    </div>
                    <h2 className="mt-4 text-2xl font-semibold tracking-[-0.025em] text-balance [overflow-wrap:anywhere] sm:text-3xl">{profile.name}</h2>
                    {profile.headline ? (
                        <p className="mt-1 text-base text-pretty [overflow-wrap:anywhere] text-foreground/80 sm:text-lg">{profile.headline}</p>
                    ) : (
                        edit && <EmptyLine onClick={edit.section('intro')}>{t('empty.headline')}</EmptyLine>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
                        {profile.location && (
                            <span className="flex min-w-0 items-center gap-1">
                                <MapPinIcon className="size-4 shrink-0" />
                                <span className="truncate">{profile.location}</span>
                            </span>
                        )}
                        <Badge tone={badgeTone(badge)} size="sm">
                            {labels.badge(badge)}
                        </Badge>
                        <span className="flex items-center gap-1.5">
                            <ExpertAvailability availability={profile.availability} />
                            {labels.availability(profile.availability)}
                        </span>
                    </div>
                </Editable>

                <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
                    <div className="flex min-w-0 flex-col gap-8">
                        {(profile.videoUrl || edit) && (
                            <Block title={t('sections.video')} onEdit={edit?.section('video')}>
                                {profile.videoUrl ? <ExpertVideo url={profile.videoUrl} className="max-w-2xl" /> : edit && <EmptyLine onClick={edit.section('video')}>{t('empty.video')}</EmptyLine>}
                            </Block>
                        )}
                        {(profile.bio || edit) && (
                            <Block title={t('sections.about')} onEdit={edit?.section('about')}>
                                {profile.bio ? <Markdown content={profile.bio} components={WITHOUT_IMAGES} className="text-sm [overflow-wrap:anywhere] text-foreground/80" /> : edit && <EmptyLine onClick={edit.section('about')}>{t('empty.about')}</EmptyLine>}
                            </Block>
                        )}
                        {(profile.projects.length > 0 || edit) && (
                            <Block title={t('sections.work')} action={edit && profile.projects.length > 0 && profile.projects.length < EXPERT_PROFILE_LIMITS.projects && <AddProject onAdd={edit.project()} />}>
                                {profile.projects.length > 0 ? <ExpertProjects projects={profile.projects} action={edit && (project => <EditProject project={project} onEdit={edit.project(project)} />)} /> : edit && <EmptyLine onClick={edit.project()}>{t('empty.work')}</EmptyLine>}
                            </Block>
                        )}
                        <div className="grid gap-8 sm:grid-cols-2">
                            {(profile.skills.length > 0 || edit) && (
                                <Block title={t('sections.skills')} onEdit={edit?.section('skills')}>
                                    {profile.skills.length > 0 ? <Chips items={profile.skills.map(labels.skill)} /> : edit && <EmptyLine onClick={edit.section('skills')}>{t('empty.skills')}</EmptyLine>}
                                </Block>
                            )}
                            {(profile.languages.length > 0 || edit) && (
                                <Block title={t('sections.languages')} onEdit={edit?.section('skills')}>
                                    {profile.languages.length > 0 ? <Chips items={profile.languages.map(labels.language)} /> : edit && <EmptyLine onClick={edit.section('skills')}>{t('empty.languages')}</EmptyLine>}
                                </Block>
                            )}
                        </div>
                    </div>

                    <div className="flex min-w-0 flex-col gap-4 self-start lg:sticky lg:top-4">
                        <Editable section={t('terms.title')} onEdit={edit?.section('terms')}>
                            <aside className="flex flex-col gap-4 rounded-2xl bg-muted/50 p-5">
                                <h3 className={cn('text-lg font-semibold tracking-[-0.02em] text-balance [overflow-wrap:anywhere]', edit && 'pe-8')}>{t('side.title', { name: profile.name })}</h3>
                                <dl className="flex flex-col gap-2 text-sm">
                                    {(profile.budget || edit) && (
                                        <div className="flex items-center justify-between gap-4">
                                            <dt className="text-muted-foreground">{t('side.budget')}</dt>
                                            <dd className="text-end font-medium">{profile.budget ?? t('side.noBudget')}</dd>
                                        </div>
                                    )}
                                    <div className="flex items-center justify-between gap-4">
                                        <dt className="text-muted-foreground">{t('side.availability')}</dt>
                                        <dd className="text-end font-medium">{labels.availability(profile.availability)}</dd>
                                    </div>
                                </dl>
                                <div className="flex flex-col gap-2">
                                    {/* A picture of the button of the site: from here, there is nobody to write to. */}
                                    <span aria-hidden className="flex h-9 w-full items-center justify-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground">
                                        <span className="truncate">{t('side.hire', { name: profile.name })}</span>
                                    </span>
                                    {booking && (
                                        <Button variant="outline" className="w-full rounded-full" asChild>
                                            <a href={booking.href} target="_blank" rel="noopener noreferrer">
                                                <CalendarIcon className="size-4" />
                                                {bookLabel(booking)}
                                            </a>
                                        </Button>
                                    )}
                                    <p className="text-center text-xs text-pretty text-muted-foreground">{edit ? t('side.note') : t('side.publicNote', { name: profile.name })}</p>
                                </div>
                            </aside>
                        </Editable>
                        {(buttons.length > 0 || edit) && (
                            <Editable section={t('links.title')} onEdit={edit?.section('links')}>
                                <section className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-5">
                                    <h3 className="text-base font-semibold tracking-[-0.02em]">{t('sections.links')}</h3>
                                    {buttons.length > 0 ? <ExpertLinkButtons links={buttons} /> : edit && <EmptyLine onClick={edit.section('links')}>{t('empty.links')}</EmptyLine>}
                                </section>
                            </Editable>
                        )}
                    </div>
                </div>
            </div>
        </article>
    )
}

function AddProject({ onAdd }: { onAdd: Press }) {
    const t = useTranslations('organization.expert.project')
    return (
        <Button type="button" variant="outline" size="sm" onClick={onAdd} className="rounded-full">
            <PlusIcon className="size-4" />
            {t('add')}
        </Button>
    )
}

function EditProject({ project, onEdit }: { project: ExpertProject; onEdit: Press }) {
    const t = useTranslations('organization.expert')
    return (
        <Button type="button" variant="outline" size="icon-sm" aria-label={t('edit', { section: project.title })} onClick={onEdit} className={cn('absolute end-2 top-2', ON_PICTURE)}>
            <PencilIcon />
        </Button>
    )
}
