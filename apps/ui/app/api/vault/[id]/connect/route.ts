import { startVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { NextResponse } from 'next/server'
import { refusalResponse } from '../../_lib/refusal-response'

// The desktop app signs a Vault entry in through the system browser (vault-connect.service.ts).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        return NextResponse.json(await startVaultSignIn(req, id))
    } catch (err) {
        return refusalResponse(err, 'startOAuthFailed')
    }
}
