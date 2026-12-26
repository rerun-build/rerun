import { hitlKindOf, pendingApprovals, pendingQuestions, pendingSpend } from '@rerun/contracts'
import type { InlineKeyboard } from './client'
import { markdownToTelegramHtml } from './html'

// A card the coworker raises in a conversation started in Telegram. Telegram says nothing of who
// clicks: only a question with one choice gets buttons, which anyone in the chat may answer as they
// could in words. An approval or a spend is answered in the app, by a member. Pure.

const MAX_OPTION_BUTTONS = 5
const BUTTON_TEXT_MAX = 64
const ANSWER = 'q:'

export type PendingQuestion = { conversationId: string; toolCallId: string; options: string[] }

export type TelegramCard = { html: string; keyboard?: InlineKeyboard; question?: Omit<PendingQuestion, 'conversationId'> }

type CardInput = { toolName: string; toolCallId: string; input: Record<string, unknown>; summary: string; conversationUrl: string; brandName: string }

function clip(text: string, max: number): string {
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/**
 * The Telegram message of a card, in Telegram's HTML. Null when the notification is no card at all.
 * Every card links to the conversation in the app, named after the workspace's brand.
 */
export function telegramCardOf({ toolName, toolCallId, input, summary, conversationUrl, brandName }: CardInput): TelegramCard | null {
    const kind = hitlKindOf(toolName)
    if (!kind) return null
    // Telegram refuses a button to an address that is not https (a local hub).
    const openInApp: InlineKeyboard = conversationUrl.startsWith('https://') ? [[{ text: `Open in ${clip(brandName, 40)}`, url: conversationUrl }]] : []

    if (kind === 'question') {
        const questions = pendingQuestions(input)
        const single = questions.length === 1 ? questions[0] : null
        if (single && !single.multiple && single.options.length > 0 && single.options.length <= MAX_OPTION_BUTTONS) {
            const options = single.options.map(option => option.label)
            return {
                html: `<b>${markdownToTelegramHtml(single.question)}</b>\nPick one, or answer in your own words.`,
                keyboard: [...options.map((label, index) => [{ text: clip(label, BUTTON_TEXT_MAX), callback_data: `${ANSWER}${index}` }]), ...openInApp],
                question: { toolCallId, options },
            }
        }
        const asked = questions.map(question => `• ${markdownToTelegramHtml(question.question)}`).join('\n')
        return { html: `<b>I have ${questions.length > 1 ? 'a few questions' : 'a question'}</b>\n${asked}\nAnswer in ${escape(brandName)}.`, keyboard: openInApp }
    }
    if (kind === 'approval') {
        const lines = pendingApprovals(input).map(item => `• ${markdownToTelegramHtml(item.action)}`)
        return { html: `<b>I need an approval</b>\n${lines.join('\n')}\nA member of ${escape(brandName)} approves it in the app.`, keyboard: openInApp }
    }
    if (kind === 'spend') return { html: `<b>I need an approval to spend</b>\n${markdownToTelegramHtml(pendingSpend(input).purpose)}\nA member of ${escape(brandName)} approves it in the app.`, keyboard: openInApp }
    return { html: `<b>I need something only ${escape(brandName)} can give me</b>\n${markdownToTelegramHtml(summary)}`, keyboard: openInApp }
}

// The choice a button names, or null for data that is not one of ours.
export function answerIndexOf(data: string | undefined): number | null {
    if (!data?.startsWith(ANSWER)) return null
    const index = Number(data.slice(ANSWER.length))
    return Number.isInteger(index) && index >= 0 && index < MAX_OPTION_BUTTONS ? index : null
}
