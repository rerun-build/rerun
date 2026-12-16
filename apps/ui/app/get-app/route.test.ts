import { describe, expect, it } from 'vitest'

import { MOBILE_APP_QR_URL } from '@/lib/mobile-app'

import { GET } from './route'

describe('GET /get-app', () => {
    it('sends a tap on the WhatsApp button on to the store redirect', () => {
        const response = GET()

        expect(response.status).toBe(302)
        expect(response.headers.get('location')).toBe(MOBILE_APP_QR_URL)
    })
})
