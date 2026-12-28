// The media a coworker makes with its Rerun credit (video, music, images): the generation entries of
// the paid data catalog, priced by the inputs that change what the provider bills.
import { z } from 'zod'

import type { PaidDataCatalogEntry } from './paid-data.js'

const prompt = z.string().min(1).max(2_000)
const firstFrame = z.string().url().optional().describe('A public image URL the video starts from: the product photo, so the product looks like itself.')
const replicateInput = (params: Record<string, unknown>) => ({ input: params })

export const VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'] as const
// Seedance 1 Lite, per second, as Treg reserves it: 720p is the catalog price.
const SEEDANCE_SECOND_MICROS: Record<(typeof VIDEO_RESOLUTIONS)[number], number> = { '480p': 18_000, '720p': 36_000, '1080p': 72_000 }
const seedanceSecondMicros = (params: Record<string, unknown>): number => SEEDANCE_SECOND_MICROS[params.resolution as keyof typeof SEEDANCE_SECOND_MICROS] ?? SEEDANCE_SECOND_MICROS['720p']

export const GPT_IMAGE_QUALITIES = ['low', 'medium', 'high'] as const
// GPT Image 2.5 on Replicate, per image, as Treg documents it: medium is the catalog price.
const GPT_IMAGE_MICROS: Record<(typeof GPT_IMAGE_QUALITIES)[number], number> = { low: 12_000, medium: 47_000, high: 128_000 }
const gptImageMicros = (params: Record<string, unknown>): number => GPT_IMAGE_MICROS[params.quality as keyof typeof GPT_IMAGE_MICROS] ?? GPT_IMAGE_MICROS.medium

export const PAID_MEDIA_CATALOG = {
    'video.generate': {
        group: 'media',
        summary: '(prompt, image, duration 4-12 s, resolution, aspect_ratio) a silent video shot from a description, Seedance 1 Lite. The default for video: cheap, up to 12 s a shot. Billed per second of video.',
        params: z.strictObject({
            prompt: prompt.describe('The shot: subject, action, camera move, light, style. Name the product the same way in every shot of one video.'),
            image: firstFrame,
            duration: z.number().int().min(4).max(12).default(5).describe('Seconds, 4 to 12.'),
            resolution: z.enum(VIDEO_RESOLUTIONS).default('720p').describe('1080p costs twice 720p, 480p half.'),
            aspect_ratio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']).default('16:9').describe('16:9 for a website or YouTube, 9:16 for Reels, TikTok and Stories, 1:1 for a feed.'),
        }),
        missField: 'media',
        unit: 'second',
        unitCostMicros: SEEDANCE_SECOND_MICROS['720p'],
        unitCostMicrosFor: seedanceSecondMicros,
        label: 'seconds of video',
        generate: { endpoint: 'replicate.video-gen.seedance-1-lite', media: 'video', body: replicateInput, defaultSeconds: 5 },
    },
    'video.sound.generate': {
        group: 'media',
        summary: '(prompt, image, duration 4, 6 or 8 s, resolution, aspect_ratio, generate_audio) a video shot with its own synced sound (speech, sound effects, ambience), Veo 3.1 Fast. Four times the price of video.generate: only when a voice, synced sound or the best quality matters. Billed per second of video.',
        params: z.strictObject({
            prompt: prompt.describe('The shot, and what is heard in it: the words said, in quotes, and the sounds.'),
            image: firstFrame,
            duration: z.union([z.literal(4), z.literal(6), z.literal(8)]).default(8).describe('Seconds: 4, 6 or 8.'),
            resolution: z.enum(['720p', '1080p']).default('1080p'),
            aspect_ratio: z.enum(['16:9', '9:16']).default('16:9'),
            generate_audio: z.boolean().default(true).describe('Leave it on: without sound, video.generate does the same for a quarter of the price.'),
        }),
        missField: 'media',
        unit: 'second',
        unitCostMicros: 150_000,
        unitCostMicrosFor: params => (params.generate_audio === false ? 100_000 : 150_000),
        label: 'seconds of video',
        generate: { endpoint: 'replicate.video-gen.veo-3.1-fast', media: 'video', body: replicateInput, defaultSeconds: 8 },
    },
    'music.generate': {
        group: 'media',
        summary: '(prompt) a 30-second music track, MP3, Lyria 3: the soundtrack of a video, a jingle, a background loop.',
        params: z.strictObject({
            prompt: prompt.describe('Genre, mood, instruments, tempo, and "instrumental" or the lyrics to sing.'),
        }),
        missField: 'media',
        unit: 'call',
        unitCostMicros: 40_000,
        label: 'music tracks',
        generate: { endpoint: 'google-ai.music-gen.lyria-3-clip', query: { model: 'lyria-3-clip-preview' }, media: 'audio', body: params => ({ contents: [{ parts: [{ text: params.prompt }] }] }) },
    },
    'image.generate': {
        group: 'media',
        summary: '(prompt, aspect_ratio) one image from a description, PNG, Flux Schnell: a visual, a thumbnail, a first frame for a video.',
        params: z.strictObject({
            prompt: prompt.describe('Subject, setting, composition, light, style.'),
            aspect_ratio: z.enum(['1:1', '16:9', '9:16', '4:5', '3:2', '2:3', '4:3', '3:4', '21:9']).default('1:1'),
        }),
        missField: 'media',
        unit: 'call',
        unitCostMicros: 3_000,
        label: 'images',
        generate: { endpoint: 'replicate.image-gen.flux-schnell', media: 'image', body: params => ({ input: { ...params, num_outputs: 1, output_format: 'png' } }) },
    },
    'image.gpt.generate': {
        group: 'media',
        summary: '(prompt, quality, aspect_ratio, input_images, background) one image from a description, PNG, GPT Image 2.5: text that must read right in the image (a poster, a menu, a slide), a precise brief, a transparent logo, or an edit of existing images. About 16 times image.generate at medium quality: only when one of those matters or the user asks for GPT Image. Billed per image, by quality.',
        params: z.strictObject({
            prompt: prompt.describe('Subject, setting, composition, light, style, and every word to write in the image, in quotes.'),
            quality: z.enum(GPT_IMAGE_QUALITIES).default('medium').describe('low for a draft, high for small text or a final visual: high costs close to three times medium, low a quarter.'),
            aspect_ratio: z.enum(['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16']).default('1:1'),
            input_images: z
                .array(z.string().url())
                .min(1)
                .max(4)
                .optional()
                .describe('Public URLs of images to edit or to take as a reference (the product, the logo, a face). Each must answer with the image itself, not a page that shows it.'),
            background: z.enum(['auto', 'opaque', 'transparent']).default('auto').describe('transparent for a logo or a sticker to lay over something else.'),
        }),
        missField: 'media',
        unit: 'call',
        unitCostMicros: GPT_IMAGE_MICROS.medium,
        unitCostMicrosFor: gptImageMicros,
        label: 'GPT images',
        generate: { endpoint: 'replicate.image-gen.gpt-image-2-5-flare', media: 'image', body: params => ({ input: { ...params, number_of_images: 1, output_format: 'png' } }) },
    },
} as const satisfies Record<string, PaidDataCatalogEntry>
