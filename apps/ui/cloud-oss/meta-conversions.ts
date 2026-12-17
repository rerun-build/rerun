import type { ServerAdConversion } from '@rerun/contracts'

// A self-hosted install runs no ads: its conversions are told to nobody, as it loads no pixel either.
export const reportServerAdConversion: (conversion: ServerAdConversion) => Promise<void> = async () => {}

// Nothing reads a kept ad click here, so none is kept: no address nor browser of a new account.
export const adClicksKept = (): boolean => false
