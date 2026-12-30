import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true, getVersion: () => '0.21.1' } }))

const { chromeUserAgent } = await import('../src/main/identity')

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'

describe('chromeUserAgent', () => {
    it('leaves plain Chrome, without the names of the app and of Electron', () => {
        expect(chromeUserAgent(CHROME.replace('Chrome/', 'rerun-dev/0.21.1 Chrome/').replace(' Safari', ' Electron/42.1.0 Safari'))).toBe(CHROME)
        expect(chromeUserAgent(CHROME.replace('Chrome/', 'Nordlys/1.0/beta helper/2 Chrome/'))).toBe(CHROME)
        expect(chromeUserAgent(`${CHROME} RerunDesktop/0.21.1 (mac; stable)`)).toBe(CHROME)
    })

    it('leaves a User-Agent it has nothing to take from as it is', () => {
        expect(chromeUserAgent(CHROME)).toBe(CHROME)
    })
})
