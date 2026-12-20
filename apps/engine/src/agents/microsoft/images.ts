import { randomUUID } from 'node:crypto'
import type { LanguageModelV3 } from '../opencode.js'
import type { ImageAnnotation } from './chathub.js'
import { copilotEndpoint } from './endpoints.js'

type Prompt = Parameters<LanguageModelV3['doStream']>[0]['prompt']

// The web app's own path for a picture: it goes up first, keyed to the conversation, and the turn names
// it in `messageAnnotations`. Measured on a paid licence (16/12/2026): an invoice read right in 13 s.
const UPLOAD_URL = 'https://substrate.office.com/m365Copilot/UploadFile'
const UPLOAD_TIMEOUT_MS = 60_000
// The web app sends four at most in one turn.
export const MAX_IMAGES_PER_TURN = 4

export type PromptImage = { mediaType: string; base64: string }

export async function uploadCopilotImage(accessToken: string, conversationId: string, image: PromptImage): Promise<ImageAnnotation> {
    const form = new URLSearchParams({ scenario: 'UploadImage', conversationId, FileBase64: `data:${image.mediaType};base64,${image.base64}` })
    for (const option of ['cwcgptvsan', 'flux_v3_gptv_enable_upload_multi_image_in_turn_wo_ch']) form.append('optionsSets', option)
    const response = await fetch(copilotEndpoint(UPLOAD_URL), {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Scenario': 'OfficeWebIncludedCopilot',
            'X-Variants': 'feature.EnableImageSupportInUploadFile',
            Origin: 'https://m365.cloud.microsoft',
            Referer: 'https://m365.cloud.microsoft/',
        },
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    })
    const body = await response.text()
    let docId: string | undefined
    try {
        docId = (JSON.parse(body) as { docId?: string }).docId
    } catch {
        docId = undefined
    }
    if (!response.ok || !docId) throw new Error(`Microsoft 365 Copilot refused the image (${response.status}): ${body.slice(0, 200)}`)
    const fileType = image.mediaType.split('/')[1]?.replace('jpeg', 'jpg').replace(/\+.*$/, '') || 'png'
    return { id: docId, messageAnnotationMetadata: { '@type': 'File', annotationType: 'File', fileType, fileName: `image-${randomUUID().slice(0, 8)}.${fileType}` }, messageAnnotationType: 'ImageFile' }
}

// The pictures of what is about to be sent: a file the person attached, and the images a tool result
// carries (`vision_analyze`, a screenshot, `fs_read` of a picture).
export function imagesOf(messages: Prompt): PromptImage[] {
    const out: PromptImage[] = []
    for (const message of messages) {
        if (message.role === 'system') continue
        for (const part of message.content as unknown as Array<Record<string, unknown>>) {
            if (part.type === 'file' && String(part.mediaType).startsWith('image/')) {
                const data = part.data
                const base64 = typeof data === 'string' ? data.replace(/^data:[^;]+;base64,/, '') : data instanceof Uint8Array ? Buffer.from(data).toString('base64') : null
                if (base64) out.push({ mediaType: String(part.mediaType), base64 })
            }
            const output = part.output as { type?: string; value?: Array<Record<string, unknown>> } | undefined
            if (part.type === 'tool-result' && output?.type === 'content') {
                for (const item of output.value ?? []) if ((item.type === 'image-data' || item.type === 'media') && typeof item.data === 'string') out.push({ mediaType: String(item.mediaType), base64: item.data })
            }
        }
    }
    return out
}
