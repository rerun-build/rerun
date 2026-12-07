import type { Client } from '@libsql/client'

// The files of this folder are the bodies of the data-dir steps, frozen as they shipped: a data-dir
// restored from an old archive must go through exactly what a data-dir of its version went through
// then, whatever the engine's stores, schemas, paths and defaults have become since. So a file here is
// never edited, a new step is a new file, and nothing here imports a live module of the engine
// (`datadir/frozen-steps.test.ts`), only node, packages, the logger and each other.
//
// What a step needs of the running engine is handed to it by the ladder (`datadir/step-io.ts`): where
// the data-dir is, the connection to its `rerun.db`, and the keyring, whose key exists only in memory.
export type StepIo = {
    dataDir: string
    rerunDb: () => Client
    // Opens a sealed credential file with the keyring and throws when it cannot; absent is null.
    readSecretFile: (path: string) => Promise<string | null>
    isSealedSecretError: (err: unknown) => boolean
    // Throws while something on disk is sealed under a key the engine does not hold.
    assertSecretsOpen: () => void
}
