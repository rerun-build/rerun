import { fileExtension, isAudioFileName, isVideoFileName } from '@rerun/contracts'

// How the viewer draws a file that is not a photo: `media` plays it in the native player, `page` loads it
// in the web view, `text` reads it and shows it as plain text, `none` sends it to another app through the
// share sheet.
export type FilePreview = 'media' | 'page' | 'text' | 'none'

// iOS's web view draws PDFs, text, spreadsheets and office documents. Its native player opens no WebM,
// which stays in the web view.
export function filePreviewOf(name: string): FilePreview {
    if (fileExtension(name) === 'webm') return 'page'
    if (isVideoFileName(name) || isAudioFileName(name)) return 'media'
    return 'page'
}
