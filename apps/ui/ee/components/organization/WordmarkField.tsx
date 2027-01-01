'use client'

import type { BrandWordmark } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { Segmented } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { ImageIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LOGO_ACCEPT } from '@/lib/workspace/logo-input'

import type { WriteGuard } from './frame/WriteGuard'

export type WordmarkSide = 'light' | 'dark'

type WordmarkFieldProps = {
    // The full logo is picked, its versions given or not yet.
    full: boolean
    wordmark: BrandWordmark
    held: WriteGuard
    error?: string
    onStyle: (full: boolean) => void
    onPick: (side: WordmarkSide, file: File) => void
    onClear: (side: WordmarkSide) => void
}

// Each version is shown on the page it is worn on.
const GROUND: Record<WordmarkSide, string> = { light: 'bg-white text-black/45', dark: 'bg-black text-white/55' }

// The agency first says whether the app wears its icon and name or its full logo, then gives the
// full logo in its light and dark versions.
export function WordmarkField({ full, wordmark, held, error, onStyle, onPick, onClear }: WordmarkFieldProps) {
    const t = useTranslations('organization.brand.wordmark')
    return (
        <Field label={t('style')} error={error}>
            <Segmented
                label={t('style')}
                value={full ? 'full' : 'icon'}
                onChange={held.allow((style: 'icon' | 'full') => onStyle(style === 'full'))}
                options={[
                    { value: 'icon', label: t('styles.icon') },
                    { value: 'full', label: t('styles.full') },
                ]}
            />
            <AnimatePresence initial={false}>
                {full && (
                    <motion.div {...MOTION.collapse} className="overflow-hidden">
                        <div className="grid grid-cols-2 gap-2 pt-3">
                            {(['light', 'dark'] as const).map(side => (
                                <WordmarkTile key={side} side={side} url={wordmark[side]} held={held} onPick={file => onPick(side, file)} onClear={() => onClear(side)} />
                            ))}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </Field>
    )
}

// One version of the logo on the page it is worn on: dropping or picking a file replaces it.
function WordmarkTile({ side, url, held, onPick, onClear }: { side: WordmarkSide; url: string | null; held: WriteGuard; onPick: (file: File) => void; onClear: () => void }) {
    const t = useTranslations('organization.brand.wordmark')
    return (
        <div className="group relative h-20">
            <FileDropzone onFiles={held.allow((files: File[]) => onPick(files[0]!))} accept={LOGO_ACCEPT} overlayLabel="" className="size-full">
                {({ inputId }) => (
                    <label htmlFor={inputId} onClick={held.guard(() => {})} aria-label={t(url ? 'replaceSide' : 'uploadSide', { side })} className={cn('flex size-full cursor-pointer items-center justify-center overflow-hidden rounded-xl p-4 ring-1 ring-border', GROUND[side])}>
                        <AnimatePresence mode="wait" initial={false}>
                            {url ? (
                                <motion.img key={url} {...MOTION.fade} src={url} alt="" className="max-h-full max-w-full object-contain" />
                            ) : (
                                <motion.span key="empty" {...MOTION.fade} className="flex items-center gap-1.5 text-sm font-medium">
                                    <ImageIcon className="size-4" />
                                    {t('upload')}
                                </motion.span>
                            )}
                        </AnimatePresence>
                    </label>
                )}
            </FileDropzone>
            {url && (
                <Button type="button" variant="secondary" size="icon-xs" aria-label={t('remove')} onClick={held.guard(onClear)} className="absolute end-1.5 top-1.5 opacity-100 transition-opacity duration-(--motion-fast) ease-standard sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <XIcon />
                </Button>
            )}
        </div>
    )
}
