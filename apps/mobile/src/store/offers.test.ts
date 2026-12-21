import { ITEMS, SELLING } from './__fixtures__/store-billing'
import { defaultOption, monthlyPlanId, planOffers, purchaseOptions, sheetSellsMore, webHeld } from './offers'

const holding = (options: Partial<typeof SELLING.options>) => ({ ...SELLING, options: { ...SELLING.options, ...options } })

describe('the offers the screens show', () => {
    it('reads the plan from the store’s prices, the yearly one per month and its saving', () => {
        expect(planOffers(ITEMS, 'en', 'trial')).toEqual({ monthly: '$29.99', yearly: '$289.99', yearlyPerMonth: '$24.17', yearlySavePercent: 19, trialDays: 3 })
    })

    it('sells the monthly plan without free days once the workspace’s trial is spent, at that product’s price', () => {
        expect(monthlyPlanId('trial')).toBe('rerun.pro.monthly')
        expect(monthlyPlanId('buy')).toBe('rerun.pro.monthly.paid')
        expect(planOffers(ITEMS, 'en', 'buy')).toMatchObject({ monthly: '$31.99', trialDays: null })
        const trialOnly = { ...ITEMS }
        delete trialOnly['rerun.pro.monthly.paid']
        expect(planOffers(trialOnly, 'en', 'buy')).toBeNull()
    })

    it('waits for both plans, and leaves the month out when the store gives no amount', () => {
        expect(planOffers(null, 'en', 'trial')).toBeNull()
        expect(planOffers({ 'rerun.pro.monthly': ITEMS['rerun.pro.monthly'] }, 'en', 'trial')).toBeNull()
        expect(planOffers({ ...ITEMS, 'rerun.pro.yearly': { ...ITEMS['rerun.pro.yearly'], amount: null } }, 'en', 'trial')?.yearlyPerMonth).toBeNull()
    })

    it('offers the credit packs the store prices, in the catalogue’s order', () => {
        const options = purchaseOptions({ kind: 'credit' }, ITEMS, SELLING)
        expect(options.map(option => option.id)).toEqual(['rerun.credit.1000', 'rerun.credit.2000'])
        expect(options[0]).toMatchObject({ kind: 'credit', credits: 1000, price: '$11.99' })
        expect(defaultOption(options)?.id).toBe('rerun.credit.1000')
    })

    it('marks the machine the store bills and starts from the next one up', () => {
        const options = purchaseOptions({ kind: 'machine' }, ITEMS, holding({ machine: 'medium', storeProducts: ['rerun.machine.medium'] }))
        expect(options.map(option => [option.id, option.current])).toEqual([
            ['rerun.machine.medium', true],
            ['rerun.machine.large', false],
        ])
        expect(defaultOption(options)?.id).toBe('rerun.machine.large')
    })

    it('picks nothing lower once the top level is held, and has nothing more to sell', () => {
        const billing = holding({ machine: 'large', storeProducts: ['rerun.machine.large'] })
        expect(defaultOption(purchaseOptions({ kind: 'machine' }, ITEMS, billing))).toBeNull()
        expect(sheetSellsMore({ kind: 'machine' }, billing)).toBe(false)
        expect(sheetSellsMore({ kind: 'machine' }, holding({ machine: 'medium', storeProducts: ['rerun.machine.medium'] }))).toBe(true)
        expect(sheetSellsMore({ kind: 'credit' }, SELLING)).toBe(true)
    })

    it('never sells a machine the web already runs the workspace on', () => {
        const billing = holding({ machine: 'medium', storeProducts: [] })
        expect(purchaseOptions({ kind: 'machine' }, ITEMS, billing).map(option => [option.id, option.current])).toEqual([['rerun.machine.large', false]])
        expect(webHeld({ kind: 'machine' }, billing)).toEqual({ kind: 'machine', size: 'medium' })
        expect(purchaseOptions({ kind: 'machine' }, ITEMS, holding({ machine: 'large', storeProducts: [] }))).toEqual([])
        expect(webHeld({ kind: 'machine' }, holding({ machine: 'medium', storeProducts: ['rerun.machine.medium'] }))).toBeNull()
    })

    it('offers storage from the level the store bills upwards', () => {
        const options = purchaseOptions({ kind: 'storage' }, ITEMS, holding({ storagePacks: 1, storeProducts: ['rerun.storage.1'] }))
        expect(options).toEqual([expect.objectContaining({ id: 'rerun.storage.1', gb: 50, current: true }), expect.objectContaining({ id: 'rerun.storage.2', gb: 100, current: false })])
    })

    it('counts the packs the web bills apart from the store’s levels, and keeps the total under the most a machine takes', () => {
        const billing = holding({ storagePacks: 2, storeProducts: [] })
        const options = purchaseOptions({ kind: 'storage' }, ITEMS, billing)
        expect(options.map(option => [option.id, option.current])).toEqual([
            ['rerun.storage.1', false],
            ['rerun.storage.2', false],
        ])
        expect(defaultOption(options)?.id).toBe('rerun.storage.1')
        expect(webHeld({ kind: 'storage' }, billing)).toEqual({ kind: 'storage', gb: 100 })
        expect(purchaseOptions({ kind: 'storage' }, ITEMS, holding({ storagePacks: 9, storeProducts: [] })).map(option => option.id)).toEqual(['rerun.storage.1'])
    })

    it('reads the accounts of a paid app the store bills apart from the web’s', () => {
        const billing = holding({ linkedinSlots: 3, storeProducts: ['rerun.linkedin.1'] })
        const items = { ...ITEMS, 'rerun.linkedin.1': ITEMS['rerun.credit.1000'], 'rerun.linkedin.2': ITEMS['rerun.credit.2000'] }
        const options = purchaseOptions({ kind: 'slot', app: 'linkedin_slot' }, items, billing)
        expect(options.map(option => [option.id, option.current])).toEqual([
            ['rerun.linkedin.1', true],
            ['rerun.linkedin.2', false],
        ])
        expect(webHeld({ kind: 'slot', app: 'linkedin_slot' }, billing)).toEqual({ kind: 'slot', accounts: 2 })
        expect(webHeld({ kind: 'credit' }, billing)).toBeNull()
    })

    it('offers nothing before the store or the hub has answered', () => {
        expect(purchaseOptions({ kind: 'credit' }, null, SELLING)).toEqual([])
        expect(purchaseOptions({ kind: 'credit' }, ITEMS, null)).toEqual([])
    })
})
