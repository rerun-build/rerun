import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useEffectEvent, useRef } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { useAttachPanel, type AttachTarget } from './attach/AttachPanelProvider'
import type { AttachAction } from './attach/AttachRows'
import { fitAttachments, libraryAttachment, MAX_ATTACHMENTS, warnTooLarge, type ComposerAttachment } from './attachments'

const NO_ACTIONS: AttachAction[] = []

/**
 * Picking files off the phone, with what did not fit said out loud. Shared by the composer and the
 * answer to a coworker's question, which attach the same way to the same folder.
 */
export function useAttachmentPicker(attachments: ComposerAttachment[], onChange: (next: ComposerAttachment[]) => void, { focus, actions = NO_ACTIONS, max = MAX_ATTACHMENTS }: { focus?: () => void; actions?: AttachAction[]; max?: number } = {}) {
    const t = useTranslations('mobileChat.composer')
    const room = Math.max(0, max - attachments.length)

    // The list moves while a picker is open: what was attached before may have landed on the machine since.
    const latest = useRef({ attachments, onChange })

    // For a list other than the one the hook was given: the answer to another step of a question.
    const keepFitting = (current: ComposerAttachment[], added: ComposerAttachment[]) => {
        const { attachments: next, tooBig, noRoom } = fitAttachments(current, added, max)
        if (tooBig.length > 0) warnTooLarge(tooBig)
        if (noRoom.length > 0) Alert.alert(t('tooManyTitle'), t('tooManyBody', { max, files: noRoom.map(file => file.name).join(', ') }))
        return next
    }

    const add = (added: ComposerAttachment[]) => latest.current.onChange(keepFitting(latest.current.attachments, added))

    const pickPhotos = async () => {
        if (room === 0) return false
        // Compatible hands over a JPEG instead of the library's HEIC, which the models do not all read.
        // A video comes as it is, HEVC included.
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: room === Infinity ? 0 : room, quality: 0.8, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible })
        if (!result.canceled) add(result.assets.map((asset, index) => libraryAttachment(asset, attachments.length + index)))
        return !result.canceled
    }

    const pickFiles = async (before: () => ComposerAttachment[] = () => []) => {
        if (room === 0) return false
        const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true }).catch(() => null)
        if (!result || result.canceled) return false
        add([...before(), ...result.assets.map(asset => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'application/octet-stream', size: asset.size }))])
        return true
    }

    const panel = useAttachPanel()
    const target = useRef<AttachTarget>({ room, add, pickPhotos, pickFiles, focus, actions })
    useEffect(() => {
        latest.current = { attachments, onChange }
        target.current = { room, add, pickPhotos, pickFiles, focus, actions }
        panel.sync(target, room)
    })
    const detach = useEffectEvent(() => panel.detach(target))
    useEffect(() => () => detach(), [])
    const shown = panel.view !== null
    const toggle = () => (shown ? panel.close() : panel.open(target))
    return { add, keepFitting, panel: { shown, toggle, close: panel.close } }
}
