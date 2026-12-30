import { PLAN_PRICES_CENTS, SLOT_APP_SLUGS } from '@rerun/contracts'
import plans from '@rerun/i18n/messages/en/landingPlans.json'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { appInfo } from './catalog'
import { APP_ADDON_KEYS } from './types'

// The site and the billing docs tell a buyer which apps cost extra, but the list of apps is written by
// hand in each of them, so a new paid app has to land everywhere, and the prices of the docs are checked
// against `@rerun/contracts` here (the pricing page reads them from there).
const pricingFaqAnswer = plans.questions.items.extras.answer
const sitePaidAppLists = {
    'the pricing FAQ': pricingFaqAnswer,
}
const billingDocs = readFileSync(path.resolve(__dirname, '../../../docs/billing.mdx'), 'utf8')
const docsPaidApps = billingDocs.slice(billingDocs.indexOf('## Paid apps'))

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six']
const PAID_APPS = SLOT_APP_SLUGS.map(slug => ({ ...appInfo(slug), slug }))
const docsPrice = (cents: number) => `\\$${cents / 100}`

describe('the paid apps a buyer reads about', () => {
    it.each(PAID_APPS)('gives the price of $name in the pricing FAQ', app => {
        expect(pricingFaqAnswer).toContain(`{${app.slug}Price}`)
    })

    it.each(Object.entries(sitePaidAppLists).flatMap(([where, text]) => PAID_APPS.map(app => ({ where, text, name: app.name }))))('names $name in $where', ({ text, name }) => {
        expect(text).toContain(name)
    })

    it.each(PAID_APPS)('names $name with its prices in the paid apps of the billing docs', app => {
        const row = docsPaidApps.split('\n').find(line => line.startsWith(`| **${app.name}** |`))
        const addon = APP_ADDON_KEYS[app.slug]
        expect(row).toContain(`${docsPrice(PLAN_PRICES_CENTS.monthly[addon])}/mo`)
        expect(row).toContain(`${docsPrice(PLAN_PRICES_CENTS.yearly[addon])}/yr`)
    })

    it('counts every paid app where the docs list what the plan includes', () => {
        expect(billingDocs).toContain(`except the ${NUMBER_WORDS[SLOT_APP_SLUGS.length]} [paid apps](#paid-apps)`)
    })
})
