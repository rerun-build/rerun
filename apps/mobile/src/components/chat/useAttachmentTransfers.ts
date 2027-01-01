import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { releaseGalleryItem } from '@/chat/attach-gallery'

import { attachmentKey, isTooLarge, patchAttachment, readAttachment, warnTooLarge, type ComposerAttachment } from './attachments'

export type UploadAttachment = (attachment: ComposerAttachment, signal: AbortSignal) => Promise<string>
type Arrived = { file: ComposerAttachment; path: string }
type Transfer = { file: ComposerAttachment; abort: AbortController; arrival: Promise<Arrived>; failed: boolean }

/**
 * Takes each file to the coworker's machine as soon as it is attached, as on the web: read off the phone,
 * then sent. One that fails says nothing until the message leaves, which tries it again.
 */
export function useAttachmentTransfers(attachments: ComposerAttachment[], patch: (key: string, change: Partial<ComposerAttachment> | null) => void, upload: UploadAttachment | undefined) {
    const transfers = useRef(new Map<string, Transfer>())
    // Uploads share one connection to the hub: sent together, big videos starve each other until the phone
    // gives up on one of them. One after the other, each has the whole connection.
    const line = useRef<Promise<unknown>>(Promise.resolve())
    // The message on its way out keeps its files, even when the conversation leaves the screen.
    const settling = useRef(false)

    const carry = async (attachment: ComposerAttachment, abort: AbortController): Promise<Arrived> => {
        const key = attachmentKey(attachment)
        const file = await readAttachment(attachment)
        if (isTooLarge(file) && !abort.signal.aborted) {
            abort.abort()
            patch(key, null)
            warnTooLarge([file])
        }
        abortedThrows(abort.signal)
        if (file !== attachment) patch(key, file)
        const turn = line.current.then(() => {
            abortedThrows(abort.signal)
            if (!upload) throw new Error('Nowhere to send the file')
            return upload(file, abort.signal)
        })
        line.current = turn.catch(() => {})
        return { file, path: await turn }
    }

    const start = (attachment: ComposerAttachment): Transfer => {
        const key = attachmentKey(attachment)
        const abort = new AbortController()
        const transfer: Transfer = { file: attachment, abort, failed: false, arrival: carry(attachment, abort) }
        transfers.current.set(key, transfer)
        patch(key, { loading: true })
        const rest = () => {
            if (transfers.current.get(key) === transfer) patch(key, { loading: false })
        }
        transfer.arrival.then(rest, () => {
            transfer.failed = true
            rest()
        })
        return transfer
    }

    const drop = (key: string, transfer: Transfer) => {
        transfers.current.delete(key)
        transfer.abort.abort()
        if (transfer.file.id) releaseGalleryItem(transfer.file.id)
    }

    const follow = useEffectEvent(() => {
        const kept = new Set(attachments.map(attachmentKey))
        for (const [key, transfer] of transfers.current) if (!kept.has(key)) drop(key, transfer)
        if (upload) for (const attachment of attachments) if (!transfers.current.has(attachmentKey(attachment))) start(attachment)
    })
    const canUpload = upload !== undefined
    useEffect(() => follow(), [attachments, canUpload])

    const dropAll = useEffectEvent(() => {
        if (!settling.current) for (const [key, transfer] of transfers.current) drop(key, transfer)
    })
    useEffect(() => () => dropAll(), [])

    // Where each file landed, once they all have. One taken out meanwhile is left out.
    const settle = async (files: ComposerAttachment[]): Promise<Arrived[]> => {
        settling.current = true
        try {
            const arrived: Arrived[] = []
            for (const file of files) {
                const known = transfers.current.get(attachmentKey(file))
                const transfer = known && !known.failed ? known : start(file)
                const arrival = await transfer.arrival.catch(error => {
                    if (transfer.abort.signal.aborted) return null
                    throw error
                })
                if (arrival) arrived.push(arrival)
            }
            return arrived
        } finally {
            settling.current = false
        }
    }

    // The message has them now: clearing the list no longer deletes their copies, which its bubble shows.
    const handOver = () => transfers.current.clear()

    return { settle, handOver }
}

function abortedThrows(signal: AbortSignal) {
    if (signal.aborted) throw new Error('The file was taken out')
}

export function useComposerAttachments(upload: UploadAttachment | undefined) {
    const [attachments, setAttachments] = useState<ComposerAttachment[]>([])
    const { settle, handOver } = useAttachmentTransfers(attachments, (key, change) => setAttachments(current => patchAttachment(current, key, change)), upload)
    // Where each file landed, the list emptied once they all have: one that failed leaves them all there.
    const takeAll = async () => {
        const arrived = await settle(attachments)
        handOver()
        setAttachments([])
        return arrived
    }
    return { attachments, setAttachments, takeAll, upload }
}
