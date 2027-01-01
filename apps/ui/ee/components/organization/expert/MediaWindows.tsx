'use client'

import { BANNER_ILLUSTRATIONS } from '@rerun/ui/banners'
import { ExpertVideo } from '@rerun/ui/experts'
import { EXPERT_PROFILE_LIMITS, expertVideoUrl, type ExpertProject } from '@rerun/ui/experts/profile'
import { MOTION } from '@rerun/ui/motion'
import { Spinner } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { BriefcaseIcon, FilmIcon, ImageIcon, UploadIcon } from '@/lib/icons'
import { randomUuid } from '@/lib/random-uuid'
import { cn } from '@/lib/utils'

import { BRAND_IMAGE_ACCEPT } from '../input'
import { SectionWindow, type SectionProps } from './SectionWindow'
import { useExpertUpload } from './useExpertUpload'

const COVER_FILES = ['violet-glossy-bloom', 'lavender-glass-vortex', 'blue-glass-bloom', 'blue-liquid-ripple', 'pastel-iridescent-bloom', 'amber-chrome-swirl', 'crimson-fluid-blob', 'dark-green-swirl-vortex', 'dark-lime-knot', 'violet-lime-fluid-blob']
const COVERS = COVER_FILES.flatMap(name => BANNER_ILLUSTRATIONS.find(banner => banner.file === `${name}.webp`)?.url ?? [])

export function CoverWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert.cover')
    const [cover, setCover] = useState(profile.coverUrl)
    const { uploading, problem, upload } = useExpertUpload('expert-cover', setCover)
    return (
        <SectionWindow {...frame} wide icon={ImageIcon} title={t('title')} description={t('description')} ready={!uploading && cover !== ''} onSubmit={() => save({ coverUrl: cover })}>
            <FileDropzone accept={BRAND_IMAGE_ACCEPT} disabled={uploading} onFiles={files => void upload(files)}>
                {({ inputId }) => (
                    <div className="space-y-3">
                        <div className="relative aspect-[3/1] overflow-hidden rounded-xl bg-muted ring-1 ring-border">
                            <AnimatePresence initial={false}>
                                <motion.img key={cover} {...MOTION.fade} src={cover} alt="" className="absolute inset-0 size-full object-cover" />
                            </AnimatePresence>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <Button asChild variant="outline" disabled={uploading}>
                                <label htmlFor={inputId} className={cn(!uploading && 'cursor-pointer')}>
                                    {uploading ? <Spinner className="size-4" /> : <UploadIcon className="size-4" />}
                                    {t('upload')}
                                </label>
                            </Button>
                            <span className={cn('text-xs text-pretty', problem ? 'text-destructive' : 'text-muted-foreground')} role={problem ? 'alert' : undefined}>
                                {problem ?? t('uploadHint')}
                            </span>
                        </div>
                    </div>
                )}
            </FileDropzone>
            <div className="space-y-2">
                <p className="text-sm font-medium">{t('pick')}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {COVERS.map((url, index) => (
                        <button key={url} type="button" aria-pressed={url === cover} aria-label={t('choice', { number: index + 1 })} disabled={uploading} onClick={() => setCover(url)} className={cn('relative aspect-[5/2] rounded-lg ring-2 ring-transparent ring-offset-2 ring-offset-popover transition-shadow duration-(--motion-fast) ease-standard hover:ring-border', url === cover && 'ring-foreground hover:ring-foreground')}>
                            <img src={url} alt="" loading="lazy" className="absolute inset-0 size-full rounded-lg object-cover" />
                        </button>
                    ))}
                </div>
            </div>
        </SectionWindow>
    )
}

export function VideoWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert.video')
    const [draft, setDraft] = useState(profile.videoUrl ?? '')
    const url = expertVideoUrl(draft)
    const invalid = draft.trim() !== '' && !url
    return (
        <SectionWindow {...frame} wide icon={FilmIcon} title={t('title')} description={t('description')} ready={!invalid} onSubmit={() => save({ videoUrl: url ?? '' })} remove={profile.videoUrl ? { label: t('remove'), onClick: () => save({ videoUrl: '' }) } : null}>
            <Field label={t('label')} htmlFor="expert-video" helperText={t('hint')} error={invalid ? t('invalid') : undefined}>
                <Input id="expert-video" inputMode="url" autoComplete="off" aria-invalid={invalid || undefined} maxLength={EXPERT_PROFILE_LIMITS.link} placeholder="https://youtube.com/watch?v=…" value={draft} onChange={event => setDraft(event.target.value)} />
            </Field>
            {url && <ExpertVideo url={url} />}
        </SectionWindow>
    )
}

export function ProjectWindow({ profile, project, save, ...frame }: SectionProps & { project: ExpertProject | null }) {
    const t = useTranslations('organization.expert.project')
    const [imageUrl, setImageUrl] = useState(project?.imageUrl ?? '')
    const [title, setTitle] = useState(project?.title ?? '')
    const [line, setLine] = useState(project?.line ?? '')
    const { uploading, problem, upload } = useExpertUpload('expert-work', setImageUrl)
    const submit = () => {
        const next: ExpertProject = { id: project?.id ?? randomUuid(), imageUrl, title: title.trim(), line: line.trim() }
        save({ projects: project ? profile.projects.map(other => (other.id === project.id ? next : other)) : [...profile.projects, next] })
    }
    const remove = project && { label: t('remove'), onClick: () => save({ projects: profile.projects.filter(other => other.id !== project.id) }) }
    return (
        <SectionWindow {...frame} wide icon={BriefcaseIcon} title={project ? t('editTitle') : t('add')} description={t('description')} ready={!uploading && imageUrl !== '' && title.trim() !== ''} onSubmit={submit} remove={remove}>
            <Field label={t('image')} helperText={t('imageHint')} error={problem ?? undefined}>
                <FileDropzone accept={BRAND_IMAGE_ACCEPT} disabled={uploading} overlayLabel={t('drop')} onFiles={files => void upload(files)}>
                    {({ inputId }) => (
                        <label htmlFor={inputId} className={cn('group/picture relative flex aspect-video max-h-80 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-border bg-muted/50 px-4 text-center text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:border-foreground/30 hover:text-foreground', !uploading && 'cursor-pointer')}>
                            {imageUrl && <motion.img key={imageUrl} {...MOTION.fade} src={imageUrl} alt="" className="absolute inset-0 size-full object-cover" />}
                            {uploading ? (
                                <Spinner className="relative size-5" />
                            ) : imageUrl ? (
                                <span className="absolute end-3 bottom-3 flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md">
                                    <UploadIcon className="size-3.5" />
                                    {t('replace')}
                                </span>
                            ) : (
                                <>
                                    <UploadIcon className="size-5" />
                                    {t('drop')}
                                </>
                            )}
                        </label>
                    )}
                </FileDropzone>
            </Field>
            <Field label={t('name')} htmlFor="expert-project-name">
                <Input id="expert-project-name" maxLength={EXPERT_PROFILE_LIMITS.projectTitle} value={title} onChange={event => setTitle(event.target.value)} />
            </Field>
            <Field label={t('line')} optional htmlFor="expert-project-line">
                <Textarea id="expert-project-line" rows={2} maxLength={EXPERT_PROFILE_LIMITS.projectLine} value={line} onChange={event => setLine(event.target.value)} />
            </Field>
        </SectionWindow>
    )
}
