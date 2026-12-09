import type Stripe from 'stripe'
import { stripe } from './stripe'

// A Checkout Session from an id a browser brought back from Stripe: null for an id Stripe does not know.
export async function findCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session | null> {
    if (!sessionId.startsWith('cs_')) return null
    try {
        return await stripe.checkout.sessions.retrieve(sessionId)
    } catch (err) {
        if ((err as { code?: string }).code === 'resource_missing') return null
        throw err
    }
}
