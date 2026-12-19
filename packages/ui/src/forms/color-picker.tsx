'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { normalizeHex } from '@rerun/contracts'

import { cn } from '../cn'
import { useKitTranslations } from '../locale'
import { ChevronDown } from '../icons'
import { FIELD_HEIGHT, useFieldList, useFieldSurface } from './field-surface'
import { Input } from './input'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

type Hsl = { h: number; s: number; l: number }

function hexToHsl(hex: string): Hsl {
    const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const delta = max - min
    const l = (max + min) / 2
    let h = 0
    if (delta) {
        if (max === r) h = ((g - b) / delta) % 6
        else if (max === g) h = (b - r) / delta + 2
        else h = (r - g) / delta + 4
    }
    return { h: (h * 60 + 360) % 360, s: delta ? delta / (1 - Math.abs(2 * l - 1)) : 0, l }
}

function hslToHex({ h, s, l }: Hsl) {
    const a = s * Math.min(l, 1 - l)
    const channel = (n: number) => {
        const k = (n + h / 30) % 12
        return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255)
    }
    return `#${[0, 8, 4].map(n => channel(n).toString(16).padStart(2, '0')).join('')}`
}

const FULL_HEX = /^#?[0-9a-f]{6}$/i

const clamp = (value: number) => Math.min(1, Math.max(0, value))

// The pointer is captured so a drag keeps going outside the area.
function useDrag(onMove: (x: number, y: number) => void) {
    const ref = useRef<HTMLDivElement>(null)
    const move = (event: PointerEvent<HTMLDivElement>) => {
        const box = ref.current?.getBoundingClientRect()
        if (box) onMove(clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height))
    }
    return {
        ref,
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            move(event)
        },
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event)
        },
    }
}

const STEP = 0.02
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }

function onArrows(event: KeyboardEvent, apply: (dx: number, dy: number) => void) {
    const delta = ARROWS[event.key]
    if (!delta) return
    event.preventDefault()
    const boost = event.shiftKey ? 5 : 1
    apply(delta[0] * boost, delta[1] * boost)
}

const THUMB = 'pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_2px_8px_rgba(0,0,0,0.35)]'

const HUE_STOPS = Array.from({ length: 13 }, (_, index) => index * 30)

type ColorProps = {
    // `#rrggbb`.
    value: string
    onChange: (hex: string) => void
    disabled?: boolean
    className?: string
}

// The colour being dragged is kept here as HSL: a hex sent back by the caller only resets it when
// it is not the one just sent, so a drag through greys keeps its hue.
function useHsl(value: string, onChange: (hex: string) => void) {
    const [hsl, setHsl] = useState<Hsl>(() => hexToHsl(value))
    const lastSent = useRef(value)

    useEffect(() => {
        if (value === lastSent.current) return
        lastSent.current = value
        setHsl(hexToHsl(value))
    }, [value])

    const send = (next: Hsl) => {
        setHsl(next)
        const hex = hslToHex(next)
        lastSent.current = hex
        onChange(hex)
    }
    return [hsl, send] as const
}

// A wheel in the manner of Arc: the angle is the hue, the distance from the centre the saturation,
// and a rail under it sets the lightness. Every move is sent as it happens, so what it colours
// follows the drag. `hex` adds the code under it, to type or paste a colour.
export function ColorWheel({ value, onChange, disabled, hex, className }: ColorProps & { hex?: boolean }) {
    const t = useKitTranslations()
    const [hsl, send] = useHsl(value, onChange)

    const wheel = useDrag((x, y) => {
        const dx = x - 0.5
        const dy = y - 0.5
        send({ ...hsl, h: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360, s: clamp(Math.hypot(dx, dy) * 2) })
    })
    const rail = useDrag(x => send({ ...hsl, l: x }))
    const current = hslToHex(hsl)
    const lightness = `${hsl.l * 100}%`
    const angle = (hsl.h * Math.PI) / 180
    const tint = `${hsl.h} ${hsl.s * 100}%`

    return (
        <div className={cn('flex flex-col gap-3', disabled && 'pointer-events-none opacity-60', className)}>
            <div className="flex flex-col items-center gap-4">
                <div
                    {...wheel}
                    role="slider"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={t('forms.colorPicker.wheel')}
                    aria-valuemin={0}
                    aria-valuemax={360}
                    aria-valuenow={Math.round(hsl.h)}
                    aria-valuetext={t('forms.colorPicker.wheelValue', { hue: Math.round(hsl.h), saturation: Math.round(hsl.s * 100) })}
                    onKeyDown={event => onArrows(event, (dx, dy) => send({ ...hsl, h: (hsl.h + dx * 360 + 360) % 360, s: clamp(hsl.s - dy) }))}
                    className="relative aspect-square w-full cursor-crosshair touch-none rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)] outline-none focus-visible:ring-3 focus-visible:ring-foreground/10"
                    style={{
                        background: `radial-gradient(closest-side, hsl(0 0% ${lightness}), transparent), conic-gradient(${HUE_STOPS.map(hue => `hsl(${hue} 100% ${lightness})`).join(', ')})`,
                    }}
                >
                    <span className={THUMB} style={{ left: `${50 + Math.sin(angle) * hsl.s * 50}%`, top: `${50 - Math.cos(angle) * hsl.s * 50}%`, background: current }} />
                </div>
                <div
                    {...rail}
                    role="slider"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={t('forms.colorPicker.lightness')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(hsl.l * 100)}
                    onKeyDown={event => onArrows(event, dx => send({ ...hsl, l: clamp(hsl.l + dx) }))}
                    className="relative h-3 w-full cursor-pointer touch-none rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)] outline-none focus-visible:ring-3 focus-visible:ring-foreground/10"
                    style={{ background: `linear-gradient(to right, hsl(${tint} 0%), hsl(${tint} 50%), hsl(${tint} 100%))` }}
                >
                    <span className={cn(THUMB, 'top-1/2')} style={{ left: `${hsl.l * 100}%`, background: current }} />
                </div>
            </div>
            {hex && <HexField value={value} onChange={onChange} />}
        </div>
    )
}

function HexField({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
    const t = useKitTranslations()
    const [draft, setDraft] = useState(value)
    const lastSeen = useRef(value)

    useEffect(() => {
        if (value === lastSeen.current) return
        lastSeen.current = value
        setDraft(value)
    }, [value])

    const send = (hex: string) => {
        lastSeen.current = hex
        onChange(hex)
    }

    // While typing, only a whole `#rrggbb` is sent and the field keeps what was typed: `0e9` is the
    // start of `0e9f8e`, not `#00ee99`. The short form is read once the field is left.
    const commitDraft = () => {
        const hex = normalizeHex(draft)
        if (hex) {
            setDraft(hex)
            send(hex)
        } else setDraft(value)
    }

    return (
        <div className="flex items-center gap-2">
            <span className="size-8 shrink-0 rounded-lg shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)]" style={{ background: value }} />
            <div className="min-w-0 flex-1">
                <Input
                    aria-label={t('forms.colorPicker.hex')}
                    hideRequired
                    value={draft}
                    spellCheck={false}
                    maxLength={7}
                    onChange={event => {
                        setDraft(event.target.value)
                        const hex = FULL_HEX.test(event.target.value.trim()) && normalizeHex(event.target.value)
                        if (hex) send(hex)
                    }}
                    onKeyDown={event => event.key === 'Enter' && commitDraft()}
                    onBlur={commitDraft}
                    className="h-8 font-mono text-xs uppercase"
                />
            </div>
        </div>
    )
}

// A field like the others: a click anywhere on it opens the wheel in the list popover, with the hex
// under it to type or paste a colour.
export function ColorPicker({ value, onChange, disabled, className }: ColorProps) {
    const t = useKitTranslations()
    const surface = useFieldSurface('trigger')
    const list = useFieldList()

    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" disabled={disabled} aria-label={t('forms.colorPicker.open')} className={cn('flex w-full items-center gap-2.5 ps-3 pe-2.5 text-sm', FIELD_HEIGHT.default, surface, className)}>
                    <span className="size-4 shrink-0 rounded-[5px] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12),inset_0_1px_0_0_rgba(255,255,255,0.3)]" style={{ background: value }} />
                    <span className="min-w-0 flex-1 truncate text-start font-mono text-xs uppercase">{value}</span>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" sideOffset={list.sideOffset} className={cn(list.content, 'w-64 p-3')}>
                <ColorWheel hex value={value} onChange={onChange} />
            </PopoverContent>
        </Popover>
    )
}
