'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { BLOB_ILLUSTRATIONS } from '@/lib/blobs/catalog'
import { CheckIcon, GlobeIcon, PencilIcon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LOGO_ACCEPT } from '@/lib/workspace/logo-input'

const VISIBLE_ILLUSTRATIONS = 10

type LogoPickerProps = {
    // What the logo shows now: the saved one, or the one picked and not yet saved.
    src: string | undefined
    onBroken: () => void
    selectedBlobUrl: string | undefined
    onPickBlob: (file: string) => void
    linkInput: string
    onLinkChange: (value: string) => void
    linkImageSrc: string | null
    linkError?: string
    onUpload: (file: File) => void
    disabled?: boolean
}

// The workspace's logo, and the button that changes it: its three sources (an illustration, a site's
// own icon, a file) open together under it. A file dropped on the logo is taken as it is.
export function WorkspaceLogoPicker({ src, onBroken, disabled, onUpload, ...sources }: LogoPickerProps) {
    const t = useTranslations('workspace.settings')
    return (
        <Popover>
            <FileDropzone onFiles={files => files[0] && onUpload(files[0])} accept={LOGO_ACCEPT} overlayLabel="" disabled={disabled} className="shrink-0 rounded-2xl">
                <PopoverTrigger asChild>
                    <button type="button" aria-label={t('changeLogo')} disabled={disabled} className="group relative block size-16 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed">
                        {src ? <img src={src} alt="" onError={onBroken} className="size-full rounded-2xl bg-muted object-cover" /> : <span className="block size-full rounded-2xl bg-muted" />}
                        <span className="absolute -end-1 -bottom-1 flex size-6 items-center justify-center rounded-full bg-background shadow-sm ring-1 ring-border transition-colors duration-(--motion-fast) ease-standard group-hover:bg-muted">
                            <PencilIcon className="size-3" />
                        </span>
                    </button>
                </PopoverTrigger>
            </FileDropzone>
            <PopoverContent align="start" className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto p-3">
                <LogoSources onUpload={onUpload} {...sources} />
            </PopoverContent>
        </Popover>
    )
}

function LogoSources({ selectedBlobUrl, onPickBlob, linkInput, onLinkChange, linkImageSrc, linkError, onUpload }: Omit<LogoPickerProps, 'src' | 'onBroken' | 'disabled'>) {
    const t = useTranslations('workspace.settings')
    const [expanded, setExpanded] = useState(false)
    const blobs = expanded ? BLOB_ILLUSTRATIONS : BLOB_ILLUSTRATIONS.slice(0, VISIBLE_ILLUSTRATIONS)
    return (
        <>
            {BLOB_ILLUSTRATIONS.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <div className="grid grid-cols-5 gap-1.5">
                        {blobs.map((blob, index) => {
                            const selected = blob.url === selectedBlobUrl
                            return (
                                <button key={blob.file} type="button" onClick={() => onPickBlob(blob.file)} aria-pressed={selected} aria-label={t('illustrationOption', { number: index + 1 })} className={cn('relative aspect-square overflow-hidden rounded-lg transition-shadow duration-(--motion-fast) ease-standard', selected ? 'ring-2 ring-foreground' : 'ring-1 ring-border hover:ring-foreground/40')}>
                                    <img src={blob.url} alt="" className="size-full object-cover" />
                                    {selected && (
                                        <span className="absolute end-1 top-1 flex size-4 items-center justify-center rounded-full bg-foreground">
                                            <CheckIcon className="size-2.5 text-background" />
                                        </span>
                                    )}
                                </button>
                            )
                        })}
                    </div>
                    {BLOB_ILLUSTRATIONS.length > VISIBLE_ILLUSTRATIONS && (
                        <Button type="button" variant="ghost" size="sm" className="-ms-2 self-start text-muted-foreground" onClick={() => setExpanded(value => !value)}>
                            {expanded ? t('showLess') : t('showAll', { count: BLOB_ILLUSTRATIONS.length })}
                        </Button>
                    )}
                </div>
            )}
            <Field label={t('logoLink')} error={linkError}>
                <div className="relative">
                    <span className="pointer-events-none absolute start-2.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center overflow-hidden rounded">{linkImageSrc ? <img src={linkImageSrc} alt="" className="size-full object-contain" /> : <GlobeIcon className="size-4 text-muted-foreground" />}</span>
                    <Input className="ps-10" placeholder="acme.com" inputMode="url" autoComplete="url" value={linkInput} onChange={event => onLinkChange(event.target.value)} />
                </div>
            </Field>
            <FileDropzone onFiles={files => files[0] && onUpload(files[0])} accept={LOGO_ACCEPT} overlayLabel="">
                {({ inputId }) => (
                    <Button asChild variant="outline" size="sm" className="w-full">
                        <label htmlFor={inputId} className="cursor-pointer">
                            <UploadIcon className="size-4" />
                            {t('uploadLogo')}
                        </label>
                    </Button>
                )}
            </FileDropzone>
        </>
    )
}
