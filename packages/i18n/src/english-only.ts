// Read only by the pages of rerun.build that exist in English alone, the home page and the blog aside
// (RER-1618): their packs are never translated, nor kept in another language. `scripts/i18n/catalog.mjs`
// reads this list from the source, so it stays a plain array of quoted names.
export const ENGLISH_ONLY_NAMESPACES = ['landingAbout', 'landingCommunity', 'landingFeatures', 'landingIndustries', 'landingPricing', 'landingResources', 'landingFeaturePages', 'landingIndustryPages', 'landingUseCases', 'landingPlans', 'landingAffiliates', 'landingWhiteLabel', 'landingCompare', 'landingGlossary', 'landingTools', 'landingToolPdfToMarkdown', 'landingToolMarkdownToPdf', 'landingToolAiPlanCalculator', 'landingToolClaudeLimitReset', 'landingToolAiStatus', 'landingToolPromptGenerator', 'landingToolPromptOptimizer'] as const

export type EnglishOnlyNamespace = (typeof ENGLISH_ONLY_NAMESPACES)[number]

export const isEnglishOnlyNamespace = (namespace: string): namespace is EnglishOnlyNamespace => (ENGLISH_ONLY_NAMESPACES as readonly string[]).includes(namespace)
