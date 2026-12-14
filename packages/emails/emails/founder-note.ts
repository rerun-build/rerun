import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";

export interface FounderNoteInput {
  firstName: string | null;
  videoUrl: string;
  unsubscribeUrl: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * The note a co-founder sends a day into a trial: plain text, no layout and no image, one question,
 * one link, and the answer goes to the help inbox. The French and English wording is the founder's
 * own, word for word.
 */
export function founderNote({ firstName, videoUrl, unsubscribeUrl, locale, brand }: FounderNoteInput): { subject: string; text: string } {
  const t = emailTranslator(locale, brand?.name);
  const lines = [
    firstName ? t("founderNote.greetingNamed", { firstName }) : t("founderNote.greeting"),
    t("founderNote.intro"),
    t("founderNote.question"),
    t("founderNote.templates"),
    t("founderNote.video", { url: videoUrl }),
    t("founderNote.reply"),
    t("founderNote.signature"),
    t("founderNote.unsubscribe", { url: unsubscribeUrl }),
  ];
  return { subject: t("founderNote.subject"), text: lines.join("\n\n") };
}
