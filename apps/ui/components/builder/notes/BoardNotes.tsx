'use client'

import { NOTE_MAX_LENGTH, NOTE_SIZE, noteCenteredAt, type BoardNote } from '@/lib/board/notes'
import { Trash2Icon } from '@/lib/icons'
import { useBoardNotesStore } from '@/stores/board-notes.store'
import { useTranslations } from 'next-intl'
import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

const SAVE_DELAY_MS = 600

function stopTouchReachingBoard(element: HTMLElement | null) {
    if (!element) return
    const stop = (event: TouchEvent) => event.stopPropagation()
    element.addEventListener('touchstart', stop, { passive: true })
    return () => element.removeEventListener('touchstart', stop)
}

export function BoardNotes({ zoom, editable }: { zoom: number; editable: boolean }) {
    const notes = useBoardNotesStore(state => state.notes)
    const addRequest = useBoardNotesStore(state => state.addRequest)
    const addNote = useBoardNotesStore(state => state.addNote)
    const originRef = useRef<HTMLDivElement>(null)
    const zoomRef = useRef(zoom)
    const handledRequest = useRef(addRequest)

    useEffect(() => {
        zoomRef.current = zoom
    }, [zoom])

    useEffect(() => {
        if (addRequest === handledRequest.current) return
        handledRequest.current = addRequest
        const origin = originRef.current
        const board = origin?.parentElement?.parentElement
        if (!origin || !board) return
        const originRect = origin.getBoundingClientRect()
        const boardRect = board.getBoundingClientRect()
        const center = { x: boardRect.left + boardRect.width / 2, y: boardRect.top + boardRect.height / 2 }
        void addNote(noteCenteredAt(center, { x: originRect.left, y: originRect.top }, zoomRef.current))
    }, [addRequest, addNote])

    return (
        <div ref={originRef} className="absolute top-0 left-0" style={{ zIndex: 999999 }}>
            {notes.map(note => (
                <StickyNote key={note.id} note={note} zoomRef={zoomRef} editable={editable} />
            ))}
        </div>
    )
}

const StickyNote = memo(function StickyNote({ note, zoomRef, editable }: { note: BoardNote; zoomRef: { current: number }; editable: boolean }) {
    const t = useTranslations('builder.notes')
    const updateNote = useBoardNotesStore(state => state.updateNote)
    const removeNote = useBoardNotesStore(state => state.removeNote)
    const rootRef = useRef<HTMLDivElement>(null)
    const [draft, setDraft] = useState<string | null>(null)
    const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null)
    const dragStart = useRef<{ pointerX: number; pointerY: number } | null>(null)
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => stopTouchReachingBoard(rootRef.current), [])
    useEffect(() => () => {
        if (saveTimer.current) clearTimeout(saveTimer.current)
    }, [])

    const saveBody = (body: string) => {
        if (saveTimer.current) clearTimeout(saveTimer.current)
        saveTimer.current = null
        if (body !== note.body) void updateNote(note.id, { body })
    }

    const handleChange = (body: string) => {
        setDraft(body)
        if (saveTimer.current) clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => saveBody(body), SAVE_DELAY_MS)
    }

    const handleBlur = () => {
        if (draft !== null) saveBody(draft)
        setDraft(null)
    }

    const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        event.stopPropagation()
        if (!editable || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        dragStart.current = { pointerX: event.clientX, pointerY: event.clientY }
        setDragOffset({ x: 0, y: 0 })
    }

    const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        const start = dragStart.current
        if (!start) return
        const zoom = zoomRef.current || 1
        setDragOffset({ x: (event.clientX - start.pointerX) / zoom, y: (event.clientY - start.pointerY) / zoom })
    }

    const endDrag = () => {
        const offset = dragOffset
        dragStart.current = null
        setDragOffset(null)
        if (offset && (offset.x !== 0 || offset.y !== 0)) void updateNote(note.id, { x: Math.round(note.x + offset.x), y: Math.round(note.y + offset.y) })
    }

    const left = note.x + (dragOffset?.x ?? 0)
    const top = note.y + (dragOffset?.y ?? 0)

    return (
        <div
            ref={rootRef}
            role="note"
            aria-label={t('label')}
            className="pointer-events-auto absolute flex flex-col rounded-sm bg-[#fff1a6] text-neutral-900 shadow-[0_6px_16px_rgba(0,0,0,0.18)]"
            style={{ left, top, width: NOTE_SIZE, height: NOTE_SIZE }}
            onPointerDown={event => event.stopPropagation()}
            onContextMenu={event => event.stopPropagation()}
        >
            <div
                className={`flex h-7 shrink-0 touch-none items-center justify-end rounded-t-sm bg-black/5 px-1 ${editable ? (dragOffset ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
                title={editable ? t('drag') : undefined}
                onPointerDown={startDrag}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
            >
                {editable && (
                    <button
                        type="button"
                        aria-label={t('delete')}
                        title={t('delete')}
                        className="flex size-6 items-center justify-center rounded-sm text-neutral-600 transition-colors hover:bg-black/10 hover:text-neutral-900"
                        onPointerDown={event => event.stopPropagation()}
                        onClick={() => void removeNote(note.id)}
                    >
                        <Trash2Icon className="size-3.5" />
                    </button>
                )}
            </div>
            <textarea
                value={draft ?? note.body}
                readOnly={!editable}
                maxLength={NOTE_MAX_LENGTH}
                placeholder={editable ? t('placeholder') : undefined}
                aria-label={t('label')}
                className="min-h-0 flex-1 resize-none bg-transparent px-3 pt-1 pb-3 text-sm leading-snug break-words text-neutral-900 outline-none placeholder:text-neutral-500"
                onChange={event => handleChange(event.target.value)}
                onBlur={handleBlur}
            />
        </div>
    )
})
