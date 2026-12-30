'use client'

import { ROW_FILES_DIR, type RowFile } from '@rerun/contracts'
import { nanoid } from 'nanoid'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useFileUploads, type UploadItem } from '@/hooks/useFileUploads'
import type { RowFilesSource } from '@/lib/data/source'

import { attachmentKind, isAttachable, type AttachmentStatus, type RowAttachment, type RowAttachmentsProps } from './row-attachments'

type RowRef = { table: string; rowid: number | string }

// What a file on its way is attached to once its bytes land: the row it was dropped on, which the
// member may have left since, and the piece it fills, if any.
type PendingUpload = RowRef & { file: File; requestId?: string }

const SHARED_FALLBACK = { kind: 'shared' } as const

function rowFilesDir({ table, rowid }: RowRef): string {
    return `${ROW_FILES_DIR}/${table}/${rowid}`
}

export function toAttachment(file: RowFile, rawUrl: (path: string) => string): RowAttachment {
    if (!file.file) return { id: file.id, label: file.label, status: file.status }
    const kind = attachmentKind({ name: file.file.name, type: file.file.mime })
    const url = rawUrl(file.file.path)
    return {
        id: file.id,
        label: file.label,
        status: file.status,
        file: {
            name: file.file.name,
            size: file.file.size,
            kind,
            url,
            thumbnailUrl: kind === 'image' ? url : undefined,
            uploadedBy: file.uploadedBy?.name ?? '',
            uploadedAt: file.uploadedAt ?? file.updatedAt,
        },
    }
}

function inFlight(item: UploadItem | undefined): boolean {
    return item !== undefined && item.status !== 'done' && item.status !== 'error'
}

const NO_FILES: RowFile[] = []

const keyOf = (ref: RowRef) => `${ref.table}:${ref.rowid}`

/** Ties the Files block of the row sheet to the files stored next to the row's database. Null when the row has none to offer. */
export function useRowAttachments(rowFiles: RowFilesSource | undefined, table: string | null, rowid: number | string | null): RowAttachmentsProps | null {
    const t = useTranslations('data.attachments')
    const tFailed = useTranslations('common.readFailed')
    const row = useMemo<RowRef | null>(() => (rowFiles && table !== null && rowid !== null ? { table, rowid } : null), [rowFiles, table, rowid])
    const rowKey = row ? keyOf(row) : null
    // Kept with the row they were read for, so another row never shows them while its own load.
    const [loaded, setLoaded] = useState<{ key: string; files: RowFile[] } | null>(null)
    const files = loaded && loaded.key === rowKey ? loaded.files : NO_FILES
    const loading = rowKey !== null && loaded?.key !== rowKey
    // An engine older than the files of a row answers 404: the sheet then stays as it was, without the block.
    const [unsupported, setUnsupported] = useState(false)
    const [pending, setPending] = useState<ReadonlyMap<string, PendingUpload>>(new Map())
    // The callbacks of an upload outlive the render that started it: they read these.
    const pendingRef = useRef(pending)
    const toasted = useRef(new Set<string>())

    useEffect(() => {
        if (!row || !rowFiles || !rowKey) return
        let live = true
        void rowFiles.list(row.table, row.rowid).then(result => {
            if (!live) return
            if (result.success) return setLoaded({ key: rowKey, files: result.files })
            if (result.code === 'dataNeedsEngineUpdate') return setUnsupported(true)
            setLoaded({ key: rowKey, files: [] })
            toast.error(result.error)
        }, () => {
            if (!live) return
            setLoaded({ key: rowKey, files: [] })
            toast.error(tFailed('title'))
        })
        return () => {
            live = false
        }
    }, [rowKey]) // eslint-disable-line react-hooks/exhaustive-deps -- the row and its source are read through `rowKey`

    const changePending = (change: (next: Map<string, PendingUpload>) => void) => {
        const next = new Map(pendingRef.current)
        change(next)
        pendingRef.current = next
        setPending(next)
    }

    const editFiles = useCallback((key: string, edit: (files: RowFile[]) => RowFile[]) => {
        setLoaded(current => (current?.key === key ? { key, files: edit(current.files) } : current))
    }, [])

    const upsert = useCallback(
        (key: string, file: RowFile) => editFiles(key, current => (current.some(f => f.id === file.id) ? current.map(f => (f.id === file.id ? file : f)) : [...current, file])),
        [editFiles]
    )

    const uploads = useFileUploads({
        target: rowFiles?.uploadTarget ?? SHARED_FALLBACK,
        nameFor: file => `${nanoid(6)}-${file.name.split(/[\\/]/).pop() ?? file.name}`,
        onRejected: message => toast.error(message),
        onFileDone: item => {
            const upload = pendingRef.current.get(item.id)
            if (!upload || !rowFiles) return
            void rowFiles.attach(upload.table, upload.rowid, { path: item.path, name: upload.file.name, size: item.size, mime: upload.file.type }, upload.requestId).then(result => {
                changePending(next => next.delete(item.id))
                if (!result.success) return void toast.error(result.error)
                upsert(keyOf(upload), result.file)
            })
        },
    })

    useEffect(() => {
        for (const item of uploads.items) {
            if (item.status !== 'error' || toasted.current.has(item.id)) continue
            toasted.current.add(item.id)
            toast.error(item.error ?? t('uploadFailed'))
        }
    }, [uploads.items, t])

    const attachments = useMemo<RowAttachment[]>(() => {
        if (!rowFiles) return []
        const onThisRow = [...pending.entries()].filter(([id, upload]) => keyOf(upload) === rowKey && inFlight(uploads.byId.get(id)))
        const progressOf = new Map(onThisRow.filter(([, upload]) => upload.requestId).map(([id, upload]) => [upload.requestId!, { item: uploads.byId.get(id)!, upload }]))
        const stored = files.map(file => {
            const attachment = toAttachment(file, rowFiles.rawUrl)
            const inProgress = progressOf.get(file.id)
            if (!inProgress) return attachment
            const { item, upload } = inProgress
            return { ...attachment, file: { name: upload.file.name, size: item.size, kind: attachmentKind(upload.file), url: '', uploadedBy: '', uploadedAt: '', progress: item.progress } }
        })
        const fresh = onThisRow
            .filter(([, upload]) => !upload.requestId)
            .map(([id, upload]): RowAttachment => ({
                id: `upload:${id}`,
                label: upload.file.name.replace(/\.[^.]+$/, ''),
                status: 'received',
                file: { name: upload.file.name, size: upload.file.size, kind: attachmentKind(upload.file), url: '', uploadedBy: '', uploadedAt: '', progress: uploads.byId.get(id)!.progress },
            }))
        return [...stored, ...fresh]
    }, [rowFiles, rowKey, files, pending, uploads.byId])

    if (!row || !rowFiles || unsupported) return null

    const onUpload = (picked: File[], requestId?: string) => {
        const accepted = picked.filter(isAttachable)
        if (accepted.length < picked.length) toast.error(t('unsupported'))
        const batch = requestId ? accepted.slice(0, 1) : accepted
        if (batch.length === 0) return
        const ids = uploads.enqueue(
            batch.map(file => ({ file, subDir: '' })),
            rowFilesDir(row)
        )
        changePending(next => ids.forEach((id, index) => next.set(id, { ...row, file: batch[index]!, requestId })))
    }

    const key = keyOf(row)

    const onStatusChange = (id: string, status: AttachmentStatus) => {
        const before = files
        editFiles(key, current => current.map(f => (f.id === id ? { ...f, status } : f)))
        void rowFiles.setStatus(row.table, id, status).then(result => {
            if (result.success) return upsert(key, result.file)
            editFiles(key, () => before)
            toast.error(result.error)
        })
    }

    const onRemove = (id: string) => {
        if (id.startsWith('upload:')) return uploads.cancel(id.slice('upload:'.length))
        // A requested piece whose file is still on its way keeps waiting: Remove stops the upload only.
        const filling = [...pendingRef.current.entries()].find(([job, upload]) => upload.requestId === id && keyOf(upload) === key && inFlight(uploads.byId.get(job)))
        if (filling) return uploads.cancel(filling[0])
        const before = files
        editFiles(key, current => current.filter(f => f.id !== id))
        void rowFiles.remove(row.table, id).then(result => {
            if (result.success) return
            editFiles(key, () => before)
            toast.error(result.error)
        })
    }

    const onRequest = (label: string) => {
        void rowFiles.request(row.table, row.rowid, label).then(result => {
            if (!result.success) return void toast.error(result.error)
            upsert(key, result.file)
        })
    }

    return { attachments, loading, onUpload, onStatusChange, onRemove, onRequest }
}
