// Read only by the pages of rerun.build that exist in English alone, the home page, the blog, Pricing
// and White label aside (RER-1618, RER-1965): their packs are never translated, nor kept in another language. `scripts/i18n/catalog.mjs`
// reads this list from the source, so it stays a plain array of quoted names.
export const ENGLISH_ONLY_NAMESPACES = ['landingAbout', 'landingCommunity', 'landingFeatures', 'landingIndustries', 'landingPricing', 'landingResources', 'landingFeaturePages', 'landingIndustryPages', 'landingUseCases', 'landingAffiliates', 'landingCompare', 'landingGlossary', 'landingTools', 'landingToolPdfToMarkdown', 'landingToolMarkdownToPdf', 'landingToolAiPlanCalculator', 'landingToolClaudeLimitReset', 'landingToolAiStatus', 'landingToolPromptGenerator', 'landingToolPromptOptimizer'] as const

export type EnglishOnlyNamespace = (typeof ENGLISH_ONLY_NAMESPACES)[number]

export const isEnglishOnlyNamespace = (namespace: string): namespace is EnglishOnlyNamespace => (ENGLISH_ONLY_NAMESPACES as readonly string[]).includes(namespace)
