'use client'

import { brandBandColors, type SignInPanel } from '@rerun/contracts'
import { ChoiceCards } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { FileDropzone } from '@/components/ui/file-dropzone'
import { ImageIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { BRAND_IMAGE_ACCEPT } from './input'

type SignInPanelFieldProps = {
    panel: SignInPanel
    // The picture given, kept while another kind is picked, so its tile still shows it.
    imageUrl: string | null
    color: string | null
    disabled?: boolean
    onChange: (panel: SignInPanel) => void
    onPickImage: (file: File) => void
}

// What fills the half of the sign-in page beside the form: nothing, the brand's colour moving, or a
// picture. The picture's drop zone opens under the tile once it is chosen.
export function SignInPanelField({ panel, imageUrl, color, disabled, onChange, onPickImage }: SignInPanelFieldProps) {
    const t = useTranslations('organization.brand.signIn')
    const swatch = brandBandColors(color)[1]
    const visual = (body: ReactNode) => <span className="mb-2 flex aspect-[16/10] w-full overflow-hidden rounded-md bg-muted ring-1 ring-border">{body}</span>
    const formHalf = (
        <span className="flex flex-1 items-center justify-center bg-background">
            <span className="h-1/2 w-1/2 rounded-sm bg-muted-foreground/15" />
        </span>
    )
    return (
        <div className="space-y-3 pt-4">
            <ChoiceCards
                label={t('title')}
                value={panel.kind}
                disabled={disabled}
                onChange={kind => onChange(kind === 'image' ? { kind: 'image', url: imageUrl } : { kind })}
                options={[
                    { value: 'none', label: t('kinds.none'), visual: visual(formHalf) },
                    {
                        value: 'colors',
                        label: t('kinds.colors'),
                        visual: visual(
                            <>
                                {formHalf}
                                <span className="flex-1" style={{ backgroundColor: swatch }} />
                            </>,
                        ),
                    },
                    {
                        value: 'image',
                        label: t('kinds.image'),
                        visual: visual(
                            <>
                                {formHalf}
                                <span className="flex flex-1 items-center justify-center text-muted-foreground">{imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4" />}</span>
                            </>,
                        ),
                    },
                ]}
            />
            <AnimatePresence initial={false}>
                {panel.kind === 'image' && (
                    <motion.div {...MOTION.collapse} className="overflow-hidden">
                        <ImageDrop url={imageUrl} disabled={disabled} onFile={onPickImage} className="mt-1 aspect-[16/10] w-full max-w-72" />
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

function ImageDrop({ url, disabled, onFile, className }: { url: string | null; disabled?: boolean; onFile: (file: File) => void; className?: string }) {
    const t = useTranslations('organization.brand.signIn')
    return (
        <FileDropzone onFiles={files => onFile(files[0])} accept={BRAND_IMAGE_ACCEPT} disabled={disabled} overlayLabel="" className={className}>
            {({ inputId }) => (
                <label htmlFor={inputId} className={cn('group relative flex size-full items-center justify-center overflow-hidden rounded-xl bg-muted ring-1 ring-border', disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer')}>
                    {url && <img src={url} alt="" className="absolute inset-0 size-full object-cover" />}
                    <span className={cn('relative flex items-center gap-1.5 rounded-full bg-background px-3 py-1 text-sm font-medium shadow-sm ring-1 ring-border', url && 'sm:opacity-0 sm:transition-opacity sm:duration-(--motion-fast) sm:ease-standard sm:group-hover:opacity-100')}>
                        <ImageIcon className="size-4" />
                        {url ? t('replace') : t('upload')}
                    </span>
                </label>
            )}
        </FileDropzone>
    )
}
