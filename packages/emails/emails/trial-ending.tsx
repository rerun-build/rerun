import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { MetaTable } from "../components/MetaTable";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface TrialEndingProps {
  workspaceName: string | null;
  /** "12 March", preformatted. */
  trialEndsLabel: string;
  daysLeft: number;
  /** Until when the workspace is saved once paused, "11 June". Preformatted. */
  keptUntilLabel: string;
  billingUrl: string;
  /** A card is on file: the plan starts on its own at the end, and the email is the reminder promised the day before. */
  hasCard?: boolean;
  /** When the first charge happens, date and time, "12 March, 14:00 UTC". Preformatted. */
  chargeLabel?: string;
  /** What the first charge will be, tax included, "$29.00". Absent when it cannot be read. */
  amountLabel?: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * The day before a trial ends. With a card on file it is the reminder the card screen promised:
 * when the plan starts, what it charges, and where to manage it. Without one it says what happens
 * without a card.
 */
export default function TrialEnding({
  workspaceName,
  trialEndsLabel,
  daysLeft,
  keptUntilLabel,
  billingUrl,
  hasCard = false,
  chargeLabel,
  amountLabel,
  boardUrl,
  appUrl,
  unsubscribeUrl,
  locale,
  brand,
}: TrialEndingProps) {
  const t = emailTranslator(locale, brand?.name);
  const workspace = workspaceName ?? t("common.yourWorkspace");
  const when = chargeLabel ?? trialEndsLabel;

  if (hasCard) {
    return (
      <Layout
        preview={t("trialEnding.preview", { date: trialEndsLabel })}
        hero={{ scene: "trial-ending", board: boardUrl }}
        appUrl={appUrl}
        unsubscribeUrl={unsubscribeUrl}
        locale={locale}
        brand={brand}
      >
        <Heading style={text.heading}>{t("trialEnding.card.heading")}</Heading>
        <Text style={text.paragraph}>
          {amountLabel
            ? t.rich("trialEnding.card.chargeWithAmount", { workspace, when, amount: amountLabel, strong })
            : t.rich("trialEnding.card.charge", { workspace, when, strong })}
        </Text>
        <Text style={text.paragraph}>{t("trialEnding.card.promise")}</Text>

        <Section style={meta}>
          <MetaTable
            locale={locale}
            rows={[
              { label: t("common.meta.workspace"), value: workspace },
              { label: t("common.meta.trialEnds"), value: when },
            ]}
          />
        </Section>

        <Section style={cta}>
          <Button brand={brand} href={billingUrl}>{t("trialEnding.card.button")}</Button>
        </Section>
        <Text style={text.footnote}>{t("trialEnding.card.footnote", { when })}</Text>
      </Layout>
    );
  }

  return (
    <Layout
      preview={t("trialEnding.preview", { date: trialEndsLabel })}
      hero={{ scene: "trial-ending", board: boardUrl }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    >
      <Heading style={text.heading}>{t("trialEnding.heading", { daysLeft })}</Heading>
      <Text style={text.paragraph}>
        {t.rich("trialEnding.endsOn", { workspace, date: trialEndsLabel, strong })}
      </Text>
      <Text style={text.paragraph}>
        {t("trialEnding.nothingDeleted", { keptUntil: keptUntilLabel })}
      </Text>

      <Section style={meta}>
        <MetaTable
          locale={locale}
          rows={[
            { label: t("common.meta.workspace"), value: workspace },
            { label: t("common.meta.trialEnds"), value: trialEndsLabel },
          ]}
        />
      </Section>

      <Section style={cta}>
        <Button brand={brand} href={billingUrl}>{t("trialEnding.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("trialEnding.footnote", { date: trialEndsLabel })}</Text>
    </Layout>
  );
}

TrialEnding.PreviewProps = {
  workspaceName: "Acme",
  trialEndsLabel: "12 March",
  daysLeft: 1,
  keptUntilLabel: "10 June",
  billingUrl: "https://app.rerun.build/?billing=1",
  hasCard: true,
  chargeLabel: "12 March, 14:00 UTC",
  amountLabel: "$29.00",
  appUrl: "https://app.rerun.build",
} satisfies TrialEndingProps;

const meta: React.CSSProperties = {
  margin: "0 0 4px",
};

const cta: React.CSSProperties = {
  margin: "24px 0",
};
