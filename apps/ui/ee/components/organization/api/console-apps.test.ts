import { describe, expect, it } from 'vitest'

import { appOfClient } from './console-apps'

describe('appOfClient', () => {
    it.each([
        ['Claude Desktop', 'claude'],
        ['ChatGPT', 'chatgpt'],
        ['T3 Code', 't3code'],
        ['openclaw-cli', 'openclaw'],
        ['Hermes Agent', 'hermes'],
        ['Zapier', null],
        [null, null],
    ])('reads %s as %s', (name, app) => {
        expect(appOfClient(name)).toBe(app)
    })
})
