import { describe, expect, it } from 'vitest'

import { signInAccountNames } from './account-name'

describe('signInAccountNames', () => {
    it('names the entry after the account its sign-in reports, giving a name that told nothing of it up', () => {
        expect(signInAccountNames({ name: 'Instagram', customLabel: 'Instagram 2' }, '@northwind', undefined)).toEqual({ label: '@northwind', customLabel: null })
        expect(signInAccountNames({ name: 'Instagram', customLabel: 'instagram' }, '@northwind', undefined)).toEqual({ label: '@northwind', customLabel: null })
        expect(signInAccountNames({ name: 'Gmail', label: 'a@example.com', customLabel: 'a@example.com' }, 'b@example.com', 'a@example.com')).toEqual({ label: 'b@example.com', customLabel: null })
    })

    it('drops what named the account it replaced when the new one cannot say who it is', () => {
        expect(signInAccountNames({ name: 'Gmail', label: 'a@example.com', customLabel: 'a@example.com' }, undefined, 'a@example.com')).toEqual({ label: null, customLabel: null })
        expect(signInAccountNames({ name: 'Gmail', label: 'a@example.com' }, undefined, 'a@example.com')).toEqual({ label: null })
    })

    it('keeps a numbered name until a sign-in says who the account is', () => {
        expect(signInAccountNames({ name: 'Instagram', label: 'Instagram 2', customLabel: 'Instagram 3' }, undefined, undefined)).toEqual({})
    })

    it('keeps a name the person typed', () => {
        expect(signInAccountNames({ name: 'Instagram', customLabel: 'Brand account' }, '@northwind', undefined)).toEqual({ label: '@northwind' })
        expect(signInAccountNames({ name: 'Instagram', customLabel: 'Instagram Brand' }, '@northwind', undefined)).toEqual({ label: '@northwind' })
        expect(signInAccountNames({ name: 'Gmail', label: 'a@example.com', customLabel: 'Work' }, undefined, 'a@example.com')).toEqual({ label: null })
    })
})
