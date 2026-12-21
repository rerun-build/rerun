/* eslint-disable @typescript-eslint/no-require-imports */
const { withStoreKitReference } = require('./with-storekit-config') as { withStoreKitReference: (scheme: string) => string }

const SCHEME = `<Scheme>
   <LaunchAction
      buildConfiguration = "Debug">
      <BuildableProductRunnable>
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction>
   </ProfileAction>
</Scheme>`

describe('withStoreKitReference', () => {
    it('names Rerun.storekit in the Run action, once', () => {
        const once = withStoreKitReference(SCHEME)
        expect(once).toContain('<StoreKitConfigurationFileReference\n         identifier = "../Rerun.storekit">\n      </StoreKitConfigurationFileReference>\n   </LaunchAction>')
        expect(withStoreKitReference(once)).toBe(once)
        expect(once.indexOf('StoreKitConfigurationFileReference')).toBeLessThan(once.indexOf('<ProfileAction>'))
    })

    it('leaves a scheme without a Run action as it is', () => {
        expect(withStoreKitReference('<Scheme>\n</Scheme>')).toBe('<Scheme>\n</Scheme>')
    })
})
