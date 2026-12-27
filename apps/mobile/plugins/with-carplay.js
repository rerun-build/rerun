// Puts the app on the car's screen through CarPlay (modules/car-play), as a voice-based conversation app.
// The phone's scene is handed to RerunPhoneSceneDelegate, which takes the React Native window a car may
// have started first instead of opening a second one; it replaces the SceneDelegate Expo's template
// declares, so the order of the plugins does not matter. UIApplicationSupportsMultipleScenes stays as it
// is: CarPlay's scene is a role of its own, which does not need it.
//
// The entitlement is Apple's to grant: a profile without it signs nothing, so app.config.ts drops this
// plugin from the builds of a personal team.

const { withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins')

const VOICE_CONVERSATION_ENTITLEMENT = 'com.apple.developer.carplay-voice-based-conversation'
const PHONE_SCENE_DELEGATE = 'RerunPhoneSceneDelegate'
const CAR_SCENE_DELEGATE = 'RerunCarPlaySceneDelegate'

function addCarScene(infoPlist) {
    const manifest = infoPlist.UIApplicationSceneManifest ?? {}
    const configurations = manifest.UISceneConfigurations ?? {}
    return {
        ...infoPlist,
        UIApplicationSceneManifest: {
            ...manifest,
            UISceneConfigurations: {
                ...configurations,
                UIWindowSceneSessionRoleApplication: [{ UISceneClassName: 'UIWindowScene', UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: PHONE_SCENE_DELEGATE }],
                CPTemplateApplicationSceneSessionRoleApplication: [{ UISceneClassName: 'CPTemplateApplicationScene', UISceneConfigurationName: 'CarPlay', UISceneDelegateClassName: CAR_SCENE_DELEGATE }],
            },
        },
    }
}

function addCarEntitlement(entitlements) {
    return { ...entitlements, [VOICE_CONVERSATION_ENTITLEMENT]: true }
}

function withCarPlay(config) {
    config = withInfoPlist(config, config => {
        config.modResults = addCarScene(config.modResults)
        return config
    })
    return withEntitlementsPlist(config, config => {
        config.modResults = addCarEntitlement(config.modResults)
        return config
    })
}

module.exports = withCarPlay
module.exports.addCarScene = addCarScene
module.exports.addCarEntitlement = addCarEntitlement
module.exports.VOICE_CONVERSATION_ENTITLEMENT = VOICE_CONVERSATION_ENTITLEMENT
