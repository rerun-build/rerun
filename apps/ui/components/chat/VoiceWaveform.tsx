'use client'

import { cn } from '@/lib/utils'
import { useElementSize } from '@rerun/ui/primitives'
import { useTheme } from 'next-themes'
import { useCallback, useEffect, useRef, useState } from 'react'

type VoiceWaveformProps = {
    /** Amplitudes in 0..1, spread across the full width whatever the bubble's size. */
    peaks: readonly number[]
    /** 0..1. Bars before it read as played. */
    progress?: number
    barWidth?: number
    barGap?: number
    barRadius?: number
    minBarHeight?: number
    height?: number
    className?: string
}

// The bar geometry and the alpha ramp come from the static mode of components/ui/live-waveform,
// so a message plays back in the same visual language it was recorded in.
const PLAYED_ALPHA_FLOOR = 0.4
const PLAYED_ALPHA_RANGE = 0.6
const UNPLAYED_ALPHA_SCALE = 0.3

/** The waveform of a recorded voice message, doubling as its progress bar. */
export function VoiceWaveform({ peaks, progress = 0, barWidth = 3, barGap = 1, barRadius = 1.5, minBarHeight = 4, height = 32, className }: VoiceWaveformProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const { width } = useElementSize(canvasRef)
    // Sampling the inherited colour is what makes the bars follow a text-* class, and re-sampling
    // it on a theme change is what makes them follow light / dark.
    const [barColor, setBarColor] = useState('')
    const { resolvedTheme } = useTheme()

    useEffect(() => {
        // The provider writes the theme on the page in an effect of its own, which runs after this one.
        const frame = requestAnimationFrame(() => {
            const canvas = canvasRef.current
            if (canvas) setBarColor(getComputedStyle(canvas).color)
        })
        return () => cancelAnimationFrame(frame)
    }, [resolvedTheme])

    const draw = useCallback(() => {
        const canvas = canvasRef.current
        if (!canvas || width <= 0 || !barColor) return

        const dpr = window.devicePixelRatio || 1
        canvas.width = width * dpr
        canvas.height = height * dpr

        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.scale(dpr, dpr)
        ctx.clearRect(0, 0, width, height)

        const step = barWidth + barGap
        const barCount = Math.max(1, Math.floor(width / step))
        const playedUntil = progress * barCount
        ctx.fillStyle = barColor

        for (let i = 0; i < barCount; i++) {
            const value = peaks.length > 0 ? (peaks[Math.floor((i / barCount) * peaks.length)] ?? 0) : 0
            const barHeight = Math.max(minBarHeight, value * height * 0.8)
            const alpha = PLAYED_ALPHA_FLOOR + value * PLAYED_ALPHA_RANGE

            ctx.globalAlpha = i < playedUntil ? alpha : alpha * UNPLAYED_ALPHA_SCALE
            ctx.beginPath()
            ctx.roundRect(i * step, (height - barHeight) / 2, barWidth, barHeight, barRadius)
            ctx.fill()
        }

        ctx.globalAlpha = 1
    }, [width, height, barWidth, barGap, barRadius, minBarHeight, peaks, progress, barColor])

    useEffect(draw, [draw])

    return <canvas ref={canvasRef} aria-hidden className={cn('block w-full min-w-0', className)} style={{ height }} />
}
