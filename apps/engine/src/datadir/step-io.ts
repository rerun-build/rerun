import { dataDir } from '../config/paths.js'
import { forgetConnectionCache } from '../connections/registry.js'
import { raw } from '../db/client.js'
import { readSecretFile } from '../secrets/files.js'
import { assertSecretsOpen } from '../secrets/keyring.js'
import { SealedSecretError } from '../secrets/seal.js'
import { forgetVaultCache } from '../vault/store.js'
import type { StepIo } from './steps/io.js'

export function stepIo(): StepIo {
    return {
        dataDir: dataDir(),
        rerunDb: raw,
        readSecretFile,
        isSealedSecretError: err => err instanceof SealedSecretError,
        assertSecretsOpen,
    }
}

// A frozen step writes connections and Vault items without going through the stores that cache them:
// whatever they read before it is read again from the disk.
export function forgetStoreCaches(): void {
    forgetConnectionCache()
    forgetVaultCache()
}
