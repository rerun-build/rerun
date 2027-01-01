'use client'

import { track } from '@rerun/analytics/client'
import { CoworkerPortrait, PortraitFace, initialsOf, type PortraitArt } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { ImagesIcon, PlusIcon, Trash2Icon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useHeldBy, type WriteGuard } from './frame/WriteGuard'
import { BRAND_IMAGE_ACCEPT } from './input'
import { Section } from './parts'
import type { WriteBlock } from './types'

// An image of Rerun's base library or one the agency uploaded: both can be renamed and removed.
export type CoworkerImage = PortraitArt & { id: string; name: string }

type CoworkerImagesProps = {
    images: CoworkerImage[]
    chiefOfStaffImageUrl: string | null
    block?: WriteBlock | null
    // Why the last files dropped were not added.
    problem?: string | null
    onAdd: (files: File[]) => void
    onRename: (id: string, name: string) => void
    onRemove: (id: string) => void
    onChiefOfStaffImage: (file: File | null) => void
}

type HeldProps = Omit<CoworkerImagesProps, 'block'> & { held: WriteGuard }

// The images an organization offers its clients' coworkers, and the one of its Chief of Staff.
export function CoworkerImages({ block = null, ...props }: CoworkerImagesProps) {
    const held = useHeldBy(block)
    return (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Library {...props} held={held} />
            <ChiefOfStaffImage {...props} held={held} />
        </div>
    )
}

function AddButton({ held, onAdd }: Pick<HeldProps, 'held' | 'onAdd'>) {
    const t = useTranslations('organization.brand.images')
    return (
        <FileDropzone onFiles={held.allow(onAdd)} accept={BRAND_IMAGE_ACCEPT} multiple overlayLabel="">
            {({ inputId }) => (
                <Button asChild variant="outline" size="sm">
                    <label htmlFor={inputId} onClick={held.guard(() => {})} className="cursor-pointer">
                        <PlusIcon />
                        {t('add')}
                    </label>
                </Button>
            )}
        </FileDropzone>
    )
}

function EmptyDrop({ held, onAdd }: Pick<HeldProps, 'held' | 'onAdd'>) {
    const t = useTranslations('organization.brand.images')
    return (
        <FileDropzone onFiles={held.allow(onAdd)} accept={BRAND_IMAGE_ACCEPT} multiple overlayLabel={t('drop')}>
            {({ inputId, dragOver }) => (
                <label
                    htmlFor={inputId}
                    onClick={held.guard(() => {})}
                    className={cn('flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:bg-muted/50', dragOver && 'border-muted-foreground bg-muted/50')}
                >
                    <ImagesIcon className="size-5" />
                    <span className="font-medium text-foreground">{t('emptyTitle')}</span>
                    <span className="max-w-64">{t('emptyHint')}</span>
                </label>
            )}
        </FileDropzone>
    )
}

function RemoveButton({ name, held, onClick, className }: { name: string; held: WriteGuard; onClick: () => void; className?: string }) {
    const t = useTranslations('organization.brand.images')
    return (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('remove', { name })} onClick={held.guard(onClick)} className={cn('shrink-0 text-muted-foreground', className)}>
            <Trash2Icon />
        </Button>
    )
}

function NameInput({ image, held, onRename, className }: { image: CoworkerImage; held: WriteGuard; onRename: CoworkerImagesProps['onRename']; className?: string }) {
    const t = useTranslations('organization.brand.images')
    return <Input aria-label={t('name')} placeholder={t('namePlaceholder')} value={image.name} maxLength={40} onChange={event => onRename(image.id, event.target.value)} className={className} {...held.field} />
}

// Tiles the size of what a client will pick from, with their name under each.
function Library({ images, held, problem, onAdd, onRename, onRemove }: HeldProps) {
    const t = useTranslations('organization.brand.images')
    return (
        <Section title={t('title')} info={t('info')} onInfo={() => track('brand_info_opened', { section: 'images' })} meta={images.length || undefined} actions={images.length > 0 && <AddButton held={held} onAdd={onAdd} />}>
            <p className="text-sm text-pretty text-muted-foreground">{t('hint')}</p>
            {problem && (
                <p role="alert" className="text-sm text-destructive">
                    {problem}
                </p>
            )}
            {images.length === 0 ? (
                <EmptyDrop held={held} onAdd={onAdd} />
            ) : (
                <FileDropzone onFiles={held.allow(onAdd)} accept={BRAND_IMAGE_ACCEPT} multiple overlayLabel={t('drop')} className="mt-1 rounded-xl">
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-3 gap-y-4">
                        {images.map(image => (
                            <motion.li key={image.id} {...MOTION.fade} className="group relative flex min-w-0 flex-col gap-1.5">
                                <span className="relative block aspect-square w-full overflow-hidden rounded-xl text-3xl ring-1 ring-foreground/10">
                                    <PortraitFace imageUrl={image.imageUrl} initials={initialsOf(image.name, 64)} />
                                </span>
                                <RemoveButton name={image.name} held={held} onClick={() => onRemove(image.id)} className="absolute end-1.5 top-1.5 bg-background/80 backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100" />
                                <NameInput image={image} held={held} onRename={onRename} className="h-7 border-transparent bg-transparent px-1.5 text-xs shadow-none hover:border-border focus-visible:border-ring" />
                            </motion.li>
                        ))}
                    </ul>
                </FileDropzone>
            )}
        </Section>
    )
}

function ChiefOfStaffImage({ chiefOfStaffImageUrl, held, onChiefOfStaffImage }: HeldProps) {
    const t = useTranslations('organization.brand.images')
    return (
        <Section title={t('chiefOfStaff')} info={t('chiefOfStaffInfo')} onInfo={() => track('brand_info_opened', { section: 'chief_of_staff' })}>
            <FileDropzone onFiles={held.allow((files: File[]) => onChiefOfStaffImage(files[0]!))} accept={BRAND_IMAGE_ACCEPT} overlayLabel="">
                {({ inputId }) => (
                    <div className="flex items-center gap-4 pt-1">
                        <label htmlFor={inputId} onClick={held.guard(() => {})} className="shrink-0 cursor-pointer rounded-full">
                            <CoworkerPortrait name={t('chiefOfStaffName')} imageUrl={chiefOfStaffImageUrl} size={72} />
                        </label>
                        <div className="flex min-w-0 flex-col items-start gap-2">
                            <p className="text-sm text-muted-foreground">{chiefOfStaffImageUrl ? t('chiefOfStaffHint') : t('chiefOfStaffInitials')}</p>
                            <div className="flex flex-wrap gap-2">
                                <Button asChild variant="outline" size="sm">
                                    <label htmlFor={inputId} onClick={held.guard(() => {})} className="cursor-pointer">
                                        <UploadIcon />
                                        {chiefOfStaffImageUrl ? t('replace') : t('upload')}
                                    </label>
                                </Button>
                                {chiefOfStaffImageUrl && (
                                    <Button type="button" variant="ghost" size="sm" onClick={held.guard(() => onChiefOfStaffImage(null))}>
                                        {t('useInitials')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </FileDropzone>
        </Section>
    )
}
