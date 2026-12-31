import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TriggeringMessage } from '@rerun/contracts'
import { expect, it } from 'vitest'

import { MessagesRunBlock } from './MessagesRunBlock'

const message: TriggeringMessage = { computer: '#studio', conversation: { id: 'chat-1', name: 'Launch', group: true }, from: { handle: 'jordan@example.com', name: 'Jordan' }, service: 'iMessage', text: '', attachments: ['IMG_1.heic', 'IMG_2.heic'] }

it('names the group, who wrote in it, and what came without a word', () => {
    const html = renderToStaticMarkup(createElement(MessagesRunBlock, { message }))
    for (const text of ['iMessage received', 'Launch', 'Jordan', '2 attachments']) expect(html).toContain(text)
    expect(html).not.toContain('IMG_1')
})
