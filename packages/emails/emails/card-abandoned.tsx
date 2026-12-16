import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { TRIAL_DAYS, type Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface CardAbandonedProps {
  /** `reminder` an hour after the card screen, `cardless` a day after it, with a trial that asks for no card. */
  variant: "reminder" | "cardless";
  firstName: string | null;
  /** The app for the reminder, the signed link that starts the trial without a card for `cardless`. */
  actionUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * Someone who reached the card screen of the trial and stopped there. The reminder keeps the promise
 * of the screen (an email the day before the first charge, a cancel in one click); the next day's
 * email takes the card out of the way.
 */
export default function CardAbandoned({ variant, firstName, actionUrl, appUrl, unsubscribeUrl, locale, brand }: CardAbandonedProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t(`cardAbandoned.${variant}.preview`, { days: TRIAL_DAYS })} hero={{ scene: "onboarding-resume" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t(`cardAbandoned.${variant}.headingNamed`, { firstName, days: TRIAL_DAYS }) : t(`cardAbandoned.${variant}.heading`, { days: TRIAL_DAYS })}</Heading>
      <Text style={text.paragraph}>{t(`cardAbandoned.${variant}.body`, { days: TRIAL_DAYS })}</Text>
      <Section style={cta}>
        <Button brand={brand} href={actionUrl}>{t(`cardAbandoned.${variant}.button`)}</Button>
      </Section>
      <Text style={text.footnote}>{t(`cardAbandoned.${variant}.footnote`)}</Text>
    </Layout>
  );
}

CardAbandoned.PreviewProps = {
  variant: "reminder",
  firstName: "Ada",
  actionUrl: "https://app.rerun.build",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies CardAbandonedProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
