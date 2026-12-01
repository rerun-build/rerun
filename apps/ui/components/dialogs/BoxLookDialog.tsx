'use client'

import { SWATCHES } from '@/components/agent/CoworkerLookPicker'
import { StickerPicker } from '@/components/agent/StickerPicker'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { useBoxViewer, useCanManageSpace } from '@/hooks/useBoxAccess'
import type { SpacePublic } from '@/lib/board/types'
import { PaintbrushIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'
import { BOX_SIGN_SPOTS, parseBoxLook, type BoxLook, type BoxSignSpot } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

const SPOT_PLACES: Record<BoxSignSpot, { left: string; top: string }> = {
    top: { left: '50%', top: '8%' },
    right: { left: '92%', top: '50%' },
    bottom: { left: '50%', top: '92%' },
    left: { left: '8%', top: '50%' },
    center: { left: '50%', top: '50%' },
}

function SpotPicker({ value, color, disabled, onChange }: { value: BoxSignSpot; color: string; disabled: boolean; onChange: (spot: BoxSignSpot) => void }) {
    const t = useTranslations('dialogs.boxLook')
    return (
        <div role="radiogroup" aria-label={t('spot')} className={cn('relative h-[104px] w-[200px] max-w-full', disabled && 'opacity-50')}>
            <svg viewBox="0 0 200 104" className="absolute inset-0 size-full" aria-hidden>
                <polygon points="100,8 184,52 100,96 16,52" fill={color} fillOpacity={0.12} stroke={color} strokeWidth={1.5} />
            </svg>
            {BOX_SIGN_SPOTS.map(spot => {
                const selected = spot === value
                return (
                    <button
                        key={spot}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={t(`spots.${spot}`)}
                        title={t(`spots.${spot}`)}
                        disabled={disabled}
                        onClick={() => onChange(spot)}
                        className="absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[50%] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
                        style={SPOT_PLACES[spot]}
                    >
                        <span className={cn('rounded-[50%] transition-all', selected ? 'size-4 ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'size-3 bg-muted-foreground/40 hover:bg-muted-foreground/70')} style={selected ? { background: color } : undefined} />
                    </button>
                )
            })}
        </div>
    )
}

export function BoxLookDialog({ space, open, onOpenChange }: { space: SpacePublic | undefined; open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations('dialogs.boxLook')
    const tLook = useTranslations('agent.coworkerLook')
    const setSpaceLook = useBoardStore(s => s.setSpaceLook)
    const viewer = useBoxViewer()
    const canManage = useCanManageSpace(space?.id)
    const look: BoxLook = parseBoxLook(space?.look) ?? {}
    const shownColor = look.color ?? 'var(--foreground)'

    const change = (patch: Partial<BoxLook>) => {
        if (!space) return
        const next = { ...look, ...patch }
        const empty = !next.color && !next.sign
        setSpaceLook(space.id, empty ? null : next, viewer)
    }

    const swatch = (selected: boolean) => cn('relative size-8 justify-self-center rounded-[50%] ring-offset-2 ring-offset-background transition-shadow', selected ? 'ring-2 ring-foreground' : 'hover:ring-2 hover:ring-foreground/30')

    return (
        <Dialog open={open && canManage} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
                <div className="flex flex-col gap-4">
                    <DialogHeaderBar icon={PaintbrushIcon} title={t('title', { name: space?.name ?? '' })} description={t('description')} />

                    <Field label={t('color')}>
                        <div className="grid grid-cols-7 gap-y-2.5">
                            <button type="button" aria-label={t('noColor')} title={t('noColor')} aria-pressed={!look.color} onClick={() => change({ color: undefined })} className={cn(swatch(!look.color), 'overflow-hidden border border-border bg-background')}>
                                <span className="absolute left-1/2 top-1/2 h-px w-[130%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-muted-foreground" />
                            </button>
                            {SWATCHES.map(({ color, name }) => (
                                <button key={color} type="button" aria-label={tLook(`colors.${name}`)} title={tLook(`colors.${name}`)} aria-pressed={look.color === color} onClick={() => change({ color })} className={swatch(look.color === color)} style={{ background: color }} />
                            ))}
                        </div>
                    </Field>

                    <Field label={t('sign')}>
                        <StickerPicker sticker={look.sign ?? null} onChange={sign => change({ sign: sign ?? undefined })} />
                    </Field>

                    <Field label={t('spot')}>
                        <div className="flex flex-wrap items-center gap-4">
                            <SpotPicker value={look.signAt ?? 'top'} color={shownColor} disabled={!look.sign} onChange={signAt => change({ signAt })} />
                            <p className="min-w-0 flex-1 text-xs text-muted-foreground">{look.sign ? t('spotHint') : t('spotNeedsSign')}</p>
                        </div>
                    </Field>

                    <DialogFooter>
                        <Button type="button" onClick={() => onOpenChange(false)}>
                            {t('done')}
                        </Button>
                    </DialogFooter>
                </div>
            </DialogContent>
        </Dialog>
    )
}
