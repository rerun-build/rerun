'use client'

import { BorderBeam } from '@rerun/ui'
import { ScrollFade, Skeleton } from '@rerun/ui/primitives'
import { CoworkerPortrait, PortraitFace, initialsOf, type PortraitArt } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { FileDropzone } from '@/components/ui/file-dropzone'
import { UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// An image of the organization's library, or one uploaded for this coworker alone.
export type LibraryImage = PortraitArt & { id: string; name: string }

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'
const LOADING_TILES = 10

type CoworkerImagePickerProps = {
    name: string
    library: LibraryImage[]
    uploaded: LibraryImage | null
    // What it wears now; null is its initials.
    selectedId: string | null
    disabled?: boolean
    // The library is still on its way: its tiles wait in place.
    loading?: boolean
    onPick: (id: string | null) => void
    onUpload: (file: File) => void
}

function Choice({ selected, label, disabled, onClick, children }: { selected: boolean; label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" aria-label={label} title={label} aria-pressed={selected} disabled={disabled} onClick={onClick} className="relative aspect-square overflow-hidden rounded-xl ring-1 ring-border transition-shadow hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60">
            {children}
            {selected && <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />}
        </button>
    )
}

function UploadTile({ disabled, onUpload, label }: { disabled?: boolean; onUpload: (file: File) => void; label: string }) {
    return (
        <FileDropzone onFiles={files => onUpload(files[0])} accept={IMAGE_ACCEPT} disabled={disabled} overlayLabel="">
            {({ inputId, dragOver }) => (
                <label htmlFor={inputId} title={label} className={cn('flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border text-[11px] text-muted-foreground transition-colors [&_svg]:size-4', dragOver && 'border-brand bg-brand/5 text-foreground', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted/60 hover:text-foreground')}>
                    <UploadIcon />
                    <span className="line-clamp-1 px-1">{label}</span>
                </label>
            )}
        </FileDropzone>
    )
}

// The image a coworker of a white label workspace wears, where a Rerun workspace dresses its buddy:
// one grid under its portrait, its initials first, then the library and an upload. A long library
// scrolls under the portrait, which stays in view.
export function CoworkerImagePicker({ name, library, uploaded, selectedId, disabled, loading, onPick, onUpload }: CoworkerImagePickerProps) {
    const t = useTranslations('agent.coworkerImage')
    const choices = uploaded ? [uploaded, ...library] : library
    const worn = choices.find(choice => choice.id === selectedId)
    return (
        <div className="flex w-full flex-col items-center gap-4">
            <CoworkerPortrait name={name} imageUrl={worn?.imageUrl} size={96} />
            <ScrollFade className="-m-1 max-h-[min(19rem,42dvh)] w-[calc(100%+0.5rem)] p-1">
                <div className="grid w-full grid-cols-4 gap-2">
                    <Choice selected={!worn} label={t('initials')} disabled={disabled} onClick={() => onPick(null)}>
                        <span className="flex size-full items-center justify-center bg-muted/40">
                            <CoworkerPortrait name={name} size={44} />
                        </span>
                    </Choice>
                    {choices.map(choice => (
                        <Choice key={choice.id} selected={choice.id === selectedId} label={choice === uploaded ? t('uploaded') : choice.name} disabled={disabled} onClick={() => onPick(choice.id)}>
                            <span className="text-2xl">
                                <PortraitFace imageUrl={choice.imageUrl} initials={initialsOf(choice.name, 64)} />
                            </span>
                        </Choice>
                    ))}
                    {loading && Array.from({ length: LOADING_TILES }, (_, index) => <Skeleton key={index} className="aspect-square rounded-xl" />)}
                    <UploadTile disabled={disabled} onUpload={onUpload} label={uploaded ? t('replaceUpload') : t('upload')} />
                </div>
            </ScrollFade>
        </div>
    )
}
