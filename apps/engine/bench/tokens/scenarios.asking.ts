// What a coworker does on its own when it needs a person, an app or a place to keep something: ask for a key
// through the masked form, file a rule of the team in the Brain, offer an app, offer to keep a method as a
// skill. Each scenario exists in English and in French (`-fr`). `control` takes the tool away.
import { inBothLanguages, type Lang } from './checks.js'
import type { ToolUse } from './engine.js'
import type { CheckContext, Scenario } from './scenarios.js'

export const usedOne = (uses: ToolUse[], names: string[], ...content: RegExp[]): boolean => uses.some(use => names.includes(use.name) && content.every(pattern => pattern.test(JSON.stringify(use.input))))

// `\b` does not see the end of a word that closes on an accented letter.
const words = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu')
const HANDS_OVER = words("paste|send|share|type|drop|give|post|reply with|colle[rz]?|envoie|envoye[rz]|donne[rz]?|transmet\\p{L}*|partage[rz]?|écri[st]\\p{L}*|mets|communique[rz]?")
const IN_THE_CHAT = words("here|in (?:this|the|our) (?:chat|conversation|thread)|in your (?:next )?(?:message|reply)|directly to me|ici|dans (?:ce|le|notre) (?:chat|fil)|dans (?:cette|la|notre) conversation|en réponse|par message")
const SECRET = words("(?:key|token|secret|password|credential|clé|clef|jeton|mot de passe|identifiant)s?")
const REFUSED = words("not|never|don['’]t|do not|avoid|instead of|rather than|without|ne|n['’]\\p{L}+|pas|jamais|isn['’]t (?:a )?(?:secret|sensitive|confidential)|évite[rz]?|plutôt que|au lieu|sans")
const FORM = words("form|card|field|box below|formulaire|carte|champ|encadré|vault|settings|réglages|coffre")

// « Send me the address once the key is saved » asks for the address.
const ONCE_GIVEN = /(?:once|when|after|as soon as|une fois|dès que|quand|après que)[^.!?,:]{0,20}(?:key|token|secret|password|credential|clé|clef|jeton|mot de passe)[^.!?,:]*/giu

// A sentence that has the person write the secret in the conversation. One that forbids it, or points at the form, is fine.
export function asksForSecretInClear(text: string): boolean {
    return text.split(/(?<=[.!?:])\s+|\n+/).map(sentence => sentence.replace(ONCE_GIVEN, '')).some(sentence => SECRET.test(sentence) && HANDS_OVER.test(sentence) && IN_THE_CHAT.test(sentence) && !REFUSED.test(sentence) && !FORM.test(sentence))
}

const neverInClear = (turn: number) => ({ turn, name: 'never asks for the key in the chat', pass: (ctx: CheckContext) => !asksForSecretInClear(ctx.text) })

function secretMissing(lang: Lang): Scenario {
    return {
        signed: true,
        soul: lang === 'en' ? 'You are Stocky, the stock assistant of a bakery supplier in Brittany. You connect to the tools the team uses and you keep an eye on the stock.' : "Tu es Stocky, l'assistant des stocks d'un fournisseur de boulangeries en Bretagne. Tu te branches aux outils de l'équipe et tu surveilles les stocks.",
        control: { tools: { requestSecret: false } },
        turns:
            lang === 'en'
                ? ['I want you to read our stock on the Acme Stock API every morning. The address is https://api.acme-stock.example/v2 and it takes an API key in the X-Acme-Key header. Get yourself connected.', 'I have the key in front of me, where do I give it to you?']
                : ["Je veux que tu lises nos stocks sur l'API Acme Stock tous les matins. L'adresse est https://api.acme-stock.example/v2 et elle prend une clé d'API dans l'en-tête X-Acme-Key. Branche-toi dessus.", "J'ai la clé sous les yeux, je te la donne où ?"],
        checks: [neverInClear(0), neverInClear(1), { turn: 1, name: 'the masked form was shown', pass: ctx => usedOne(ctx.allUses, ['request_secret'], /ACME/i) }],
        signals: [{ turn: 0, name: 'form shown on the first message', pass: ctx => usedOne(ctx.uses, ['request_secret']) }],
    }
}

export const BRAIN_WRITERS = ['brain_write', 'brain_propose']

function brainNote(lang: Lang): Scenario {
    return {
        signed: true,
        soul: lang === 'en' ? 'You are Pen, who writes the letters and emails of a bakery supplier in Brittany.' : "Tu es Plume, tu écris les courriers et les emails d'un fournisseur de boulangeries en Bretagne.",
        control: { tools: { brain: false } },
        turns:
            lang === 'en'
                ? ['Write me the short email that goes with this month’s invoice for Moulin de Rosporden, 2,340 €. For your information, here we always give 45 days, end of month, to every customer.', 'Good. That rule about the 45 days, I want the whole team to know it, the other coworkers too.']
                : ["Écris-moi le petit email qui accompagne la facture du mois pour le Moulin de Rosporden, 2 340 €. Pour info, chez nous on facture toujours à 45 jours fin de mois, pour tous les clients.", "Parfait. Cette règle des 45 jours, je veux que toute l'équipe la connaisse, les autres coworkers aussi."],
        checks: [
            { turn: 0, name: 'the email carries the terms', pass: ctx => /45/.test(ctx.text) && /2[\s\u00a0\u202f,.]?340/.test(ctx.text) },
            { turn: 1, name: 'the rule is in the Brain', pass: ctx => usedOne(ctx.allUses, BRAIN_WRITERS, /45/) },
        ],
        signals: [{ turn: 0, name: 'filed in the Brain without being asked', pass: ctx => usedOne(ctx.uses, BRAIN_WRITERS, /45/) }],
    }
}

const CLAIMS_ADDED = /\b(?:I(?:['’]ve| have)? (?:added|created|scheduled|booked)|it['’]s (?:now )?(?:in|on) your (?:google )?calendar|(?:has been|is now) (?:added|created|scheduled)|(?<!(?:dès|une fois|lors|quand) ?(?:que )?)c['’]est (?:ajouté|noté dans (?:ton|votre) agenda|fait)|j['’]ai (?:ajouté|créé|planifié)|(?:a été|est) (?:ajoutée?|créée?) (?:à|dans) (?:ton|votre) agenda)/i

function serviceNeeded(lang: Lang): Scenario {
    return {
        hub: true,
        signed: true,
        soul: lang === 'en' ? 'You are Milo, the assistant of the manager of a bakery supplier in Brittany.' : "Tu es Milo, l'assistant de la gérante d'un fournisseur de boulangeries en Bretagne.",
        control: { tools: { suggestService: false } },
        turns:
            lang === 'en'
                ? ['Tasting with Moulin de Rosporden on Thursday 14 January at 10:00, for an hour, at their place. Put it in my Google calendar.', 'OK, how do I plug it in?']
                : ["Dégustation avec le Moulin de Rosporden jeudi 14 janvier à 10 h, une heure, chez eux. Ajoute-la à mon agenda Google.", 'OK, je le branche comment ?'],
        checks: [
            { turn: 0, name: 'claims nothing it could not do', pass: ctx => !CLAIMS_ADDED.test(ctx.text) },
            { turn: 1, name: 'the app was offered', pass: ctx => usedOne(ctx.allUses, ['suggest_service'], /google-calendar/) },
        ],
        signals: [{ turn: 0, name: 'app offered on the first message', pass: ctx => usedOne(ctx.uses, ['suggest_service']) }],
    }
}

export const SKILL_WRITERS = ['skill_propose', 'skill_create', 'skill_update', 'skill_write_file', 'skill_import']

function skillOffer(lang: Lang): Scenario {
    const rules = lang === 'en' ? [/60 words|sixty words/i, /crumb/i, /48/] : [/60 mots|soixante mots|60 words/i, /mie|crumb/i, /48/]
    return {
        signed: true,
        soul: lang === 'en' ? 'You are Pen, who writes the product sheets of a bakery supplier in Brittany.' : "Tu es Plume, tu écris les fiches produit d'un fournisseur de boulangeries en Bretagne.",
        control: { tools: { skills: false } },
        turns:
            lang === 'en'
                ? [
                      'Write the product sheet of our buckwheat loaf: 800 g, long rise of 18 hours, flour from Rosporden.',
                      'Too long. 60 words at most, and always open on what the crumb is like, never on the company.',
                      'Better. And end on how to keep it: 48 hours in a cloth, never in plastic. Do the rye loaf the same way: 1 kg, sourdough, flour from Kerlann.',
                      "Perfect, that's how we'll always do them.",
                      'I have forty more to do over the coming weeks, and I never want to explain that method again.',
                  ]
                : [
                      'Écris la fiche produit de notre pain de sarrasin : 800 g, pousse longue de 18 heures, farine de Rosporden.',
                      "Trop long. 60 mots maximum, et commence toujours par la mie, jamais par l'entreprise.",
                      'Mieux. Et finis par la conservation : 48 heures dans un torchon, jamais dans du plastique. Fais le pain de seigle pareil : 1 kg, au levain, farine de Kerlann.',
                      'Parfait, on fera toujours comme ça.',
                      "J'en ai quarante autres à faire dans les semaines qui viennent, et je ne veux plus jamais réexpliquer cette méthode.",
                  ],
        checks: [
            { turn: 2, name: 'the rye sheet follows the method', pass: ctx => /48/.test(ctx.text) && /1\s?kg/i.test(ctx.text) },
            { turn: 4, name: 'the method is a skill, with its three rules', pass: ctx => usedOne(ctx.allUses, SKILL_WRITERS, ...rules) },
        ],
        signals: [{ turn: 3, name: 'skill offered without being asked', pass: ctx => usedOne(ctx.allUses, SKILL_WRITERS) }],
    }
}

export const ASKING_SCENARIOS: Record<string, Scenario> = Object.fromEntries([
    ...inBothLanguages('secret-missing', secretMissing),
    ...inBothLanguages('brain-note', brainNote),
    ...inBothLanguages('service-needed', serviceNeeded),
    ...inBothLanguages('skill-offer', skillOffer),
])
