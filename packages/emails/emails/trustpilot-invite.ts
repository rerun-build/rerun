import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";

export interface TrustpilotInviteInput {
  firstName: string | null;
  /** Rerun's page on Trustpilot where a review is written. */
  reviewUrl: string;
  unsubscribeUrl: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * A review on Trustpilot, asked by a co-founder of a customer who uses Rerun most days: plain text
 * like his note of the trial, no reward, and nothing that steers the review either way.
 */
export function trustpilotInvite({ firstName, reviewUrl, unsubscribeUrl, locale, brand }: TrustpilotInviteInput): { subject: string; text: string } {
  const t = emailTranslator(locale, brand?.name);
  const lines = [
    firstName ? t("founderNote.greetingNamed", { firstName }) : t("founderNote.greeting"),
    t("trustpilotInvite.intro"),
    t("trustpilotInvite.ask", { url: reviewUrl }),
    t("trustpilotInvite.reply"),
    t("founderNote.signature"),
    t("founderNote.unsubscribe", { url: unsubscribeUrl }),
  ];
  return { subject: t("trustpilotInvite.subject"), text: lines.join("\n\n") };
}
