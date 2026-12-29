'use client'

import { type RefObject, useLayoutEffect, useRef, useState } from 'react'

import { cn } from '../cn'
import { createScramble, SCRAMBLE } from './scramble'
import { prefersReducedMotion } from './use-prefers-reduced-motion'

type ScrambleTextProps = {
    text: string
    className?: string
    // What the person last saw, held by a parent that outlives this text: a name edited in a field that
    // takes its place scrambles once the field closes. Left out, only a change while mounted plays.
    shown?: RefObject<string | null>
    // Moves on when the text is read again rather than changed: what it becomes then is simply there.
    readKey?: string | number
}

// A name that turns into the new one letter by letter when it changes, never as it first shows. A
// screen reader and the server get the real text all along: only the letters drawn over it are random.
export function ScrambleText({ text, className, shown, readKey }: ScrambleTextProps) {
    const ownShown = useRef<string | null>(null)
    const last = shown ?? ownShown
    const lastReadKey = useRef(readKey)
    const [letters, setLetters] = useState<string | null>(null)

    // Before the paint: the new text would flash whole otherwise.
    useLayoutEffect(() => {
        const readAgain = lastReadKey.current !== readKey
        lastReadKey.current = readKey
        const from = last.current
        if (from === null || from === text || readAgain || prefersReducedMotion()) {
            last.current = text
            setLetters(null)
            return
        }
        const step = createScramble(from, text)
        let steppedAt = 0
        let frame = requestAnimationFrame(function play(now) {
            frame = requestAnimationFrame(play)
            if (now - steppedAt <= SCRAMBLE.stepMs) return
            steppedAt = now
            const next = step()
            last.current = next.text
            setLetters(next.done ? null : next.text)
            if (next.done) cancelAnimationFrame(frame)
        })
        setLetters(from)
        return () => cancelAnimationFrame(frame)
    }, [text, readKey, last])

    return (
        <span className={cn('relative', className)}>
            {letters === null ? (
                text
            ) : (
                <>
                    <span className="sr-only">{text}</span>
                    <span aria-hidden>{letters}</span>
                </>
            )}
        </span>
    )
}
