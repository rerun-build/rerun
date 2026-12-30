import { DEFAULT_LOCALE, fillBrand, mergeMessages, type Locale } from "@rerun/i18n";
import arabic from "@rerun/i18n/messages/ar/emails.json";
import bulgarian from "@rerun/i18n/messages/bg/emails.json";
import czech from "@rerun/i18n/messages/cs/emails.json";
import german from "@rerun/i18n/messages/de/emails.json";
import english from "@rerun/i18n/messages/en/emails.json";
import spanish from "@rerun/i18n/messages/es/emails.json";
import french from "@rerun/i18n/messages/fr/emails.json";
import hebrew from "@rerun/i18n/messages/he/emails.json";
import indonesian from "@rerun/i18n/messages/id/emails.json";
import italian from "@rerun/i18n/messages/it/emails.json";
import japanese from "@rerun/i18n/messages/ja/emails.json";
import korean from "@rerun/i18n/messages/ko/emails.json";
import macedonian from "@rerun/i18n/messages/mk/emails.json";
import malay from "@rerun/i18n/messages/ms/emails.json";
import dutch from "@rerun/i18n/messages/nl/emails.json";
import polish from "@rerun/i18n/messages/pl/emails.json";
import portuguese from "@rerun/i18n/messages/pt/emails.json";
import romanian from "@rerun/i18n/messages/ro/emails.json";
import russian from "@rerun/i18n/messages/ru/emails.json";
import serbian from "@rerun/i18n/messages/sr/emails.json";
import turkish from "@rerun/i18n/messages/tr/emails.json";
import ukrainian from "@rerun/i18n/messages/uk/emails.json";
import vietnamese from "@rerun/i18n/messages/vi/emails.json";
import chinese from "@rerun/i18n/messages/zh/emails.json";
import taiwanese from "@rerun/i18n/messages/zh-TW/emails.json";
import { createTranslator } from "use-intl/core";

export type { Locale as EmailLocale };

const PACKS: Record<Locale, typeof english | Partial<typeof english>> = {
  en: english,
  fr: french,
  es: spanish,
  pt: portuguese,
  de: german,
  tr: turkish,
  ar: arabic,
  zh: chinese,
  "zh-TW": taiwanese,
  he: hebrew,
  ko: korean,
  ro: romanian,
  uk: ukrainian,
  nl: dutch,
  vi: vietnamese,
  ja: japanese,
  it: italian,
  ru: russian,
  bg: bulgarian,
  sr: serbian,
  mk: macedonian,
  cs: czech,
  pl: polish,
  id: indonesian,
  ms: malay,
};

// Built synchronously: an email is rendered once, outside any request, by code that already knows
// its reader. Merging over an empty base drops the translator notes (`_context`) of the source, and
// a key missing from a pack reads in English.
export function emailTranslator(locale: Locale = DEFAULT_LOCALE, brandName?: string) {
  const emails = fillBrand(mergeMessages({} as typeof english, english, locale === DEFAULT_LOCALE ? undefined : PACKS[locale]), brandName);
  return createTranslator({ locale, messages: { emails }, namespace: "emails" });
}

export type EmailTranslator = ReturnType<typeof emailTranslator>;
