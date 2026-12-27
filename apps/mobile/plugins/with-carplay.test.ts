type InfoPlist = Record<string, unknown> & { UIApplicationSceneManifest?: { UIApplicationSupportsMultipleScenes?: boolean; UISceneConfigurations?: Record<string, Record<string, string>[]> } }

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addCarEntitlement, addCarScene, VOICE_CONVERSATION_ENTITLEMENT } = require('./with-carplay') as {
    addCarScene: (infoPlist: InfoPlist) => InfoPlist
    addCarEntitlement: (entitlements: Record<string, unknown>) => Record<string, unknown>
    VOICE_CONVERSATION_ENTITLEMENT: string
}

const EXPO_TEMPLATE: InfoPlist = {
    CFBundleName: 'Rerun',
    UIApplicationSceneManifest: {
        UIApplicationSupportsMultipleScenes: false,
        UISceneConfigurations: {
            UIWindowSceneSessionRoleApplication: [{ UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate' }],
        },
    },
}

describe('with-carplay', () => {
    it('gives the phone the delegate that takes a window the car started, and adds the car scene', () => {
        const infoPlist = addCarScene(EXPO_TEMPLATE)

        expect(infoPlist.UIApplicationSceneManifest?.UISceneConfigurations).toEqual({
            UIWindowSceneSessionRoleApplication: [{ UISceneClassName: 'UIWindowScene', UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: 'RerunPhoneSceneDelegate' }],
            CPTemplateApplicationSceneSessionRoleApplication: [{ UISceneClassName: 'CPTemplateApplicationScene', UISceneConfigurationName: 'CarPlay', UISceneDelegateClassName: 'RerunCarPlaySceneDelegate' }],
        })
        expect(infoPlist.UIApplicationSceneManifest?.UIApplicationSupportsMultipleScenes).toBe(false)
        expect(infoPlist.CFBundleName).toBe('Rerun')
    })

    it('writes a manifest of its own when the template has none, and gives the same result run twice', () => {
        const once = addCarScene({})

        expect(Object.keys(once.UIApplicationSceneManifest?.UISceneConfigurations ?? {})).toEqual(['UIWindowSceneSessionRoleApplication', 'CPTemplateApplicationSceneSessionRoleApplication'])
        expect(addCarScene(once)).toEqual(once)
    })

    it('asks for the voice conversation entitlement next to the others', () => {
        expect(addCarEntitlement({ 'aps-environment': 'production' })).toEqual({ 'aps-environment': 'production', [VOICE_CONVERSATION_ENTITLEMENT]: true })
    })
})
