import { claimVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { signInClaimSchema } from '@rerun/contracts'
import { NextResponse } from 'next/server'
import { refusalResponse } from '../../_lib/refusal-response'

// The token the callback parked for the desktop app, claimed for the entry it was started for, which
// turns active at once: the screen that started the sign-in may be gone by then.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const { claim } = signInClaimSchema.parse(await req.json())
        await claimVaultSignIn(id, claim, { activate: true })
        return new NextResponse(null, { status: 204 })
    } catch (err) {
        return refusalResponse(err, 'authorizationFailed')
    }
}
