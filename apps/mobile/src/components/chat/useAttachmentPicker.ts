import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { fitAttachments, imageAttachment, libraryAttachment, MAX_ATTACHMENTS, warnTooLarge, type ComposerAttachment } from './attachments'

/**
 * Picking files off the phone, with what did not fit said out loud. Shared by the composer and the
 * answer to a coworker's question, which attach the same way to the same folder.
 */
export function useAttachmentPicker(attachments: ComposerAttachment[], onChange: (next: ComposerAttachment[]) => void) {
    const t = useTranslations('mobileChat.composer')

    // The list moves while a picker is open: what was attached before may have landed on the machine since.
    const latest = useRef({ attachments, onChange })
    useEffect(() => {
        latest.current = { attachments, onChange }
    })

    // For a list other than the one the hook was given: the answer to another step of a question.
    const keepFitting = (current: ComposerAttachment[], added: ComposerAttachment[]) => {
        const { attachments: next, tooBig, noRoom } = fitAttachments(current, added)
        if (tooBig.length > 0) warnTooLarge(tooBig)
        if (noRoom.length > 0) Alert.alert(t('tooManyTitle'), t('tooManyBody', { max: MAX_ATTACHMENTS, files: noRoom.map(file => file.name).join(', ') }))
        return next
    }

    const add = (added: ComposerAttachment[]) => latest.current.onChange(keepFitting(latest.current.attachments, added))

    const pickPhotos = async () => {
        const room = MAX_ATTACHMENTS - attachments.length
        if (room <= 0) return
        // Compatible hands over a JPEG instead of the library's HEIC, which the models do not all read.
        // A video comes as it is, HEVC included.
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.8, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible })
        if (!result.canceled) add(result.assets.map((asset, index) => libraryAttachment(asset, attachments.length + index)))
    }

    const takePhoto = async () => {
        if (attachments.length >= MAX_ATTACHMENTS) return
        const { granted } = await ImagePicker.requestCameraPermissionsAsync()
        if (!granted) return
        const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 }).catch(() => null)
        if (result && !result.canceled) add([imageAttachment(result.assets[0].uri, attachments.length)])
    }

    const pickFiles = async () => {
        if (attachments.length >= MAX_ATTACHMENTS) return
        const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true }).catch(() => null)
        if (result && !result.canceled) add(result.assets.map(asset => ({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'application/octet-stream', size: asset.size })))
    }

    return { add, keepFitting, pickPhotos, takePhoto, pickFiles }
}
