import * as React from "react";
import { Heading, Link, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text, theme } from "../theme";

export type AgencyWhiteLabelVariant = "intro" | "cancelled";

export interface AgencyWhiteLabelProps {
  /** `intro` a week after signing up, `cancelled` three days after asking to cancel. */
  variant: AgencyWhiteLabelVariant;
  firstName: string | null;
  /** The Academy video the email is built around, and its thumbnail, which opens the email. */
  videoUrl: string;
  thumbnailUrl: string;
  /** The white label page. */
  whiteLabelUrl: string;
  /** A call to talk it through, offered and never required. */
  callUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * An account that looks like an agency, a freelance or a consultancy: the white label, which runs
 * coworkers for each client in a workspace of its own, under the agency's brand.
 */
export default function AgencyWhiteLabel({ variant, firstName, videoUrl, thumbnailUrl, whiteLabelUrl, callUrl, appUrl, unsubscribeUrl, locale, brand }: AgencyWhiteLabelProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t(`agencyWhiteLabel.${variant}.preview`)} hero={{ video: { url: videoUrl, thumbnail: thumbnailUrl } }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t(`agencyWhiteLabel.${variant}.headingNamed`, { firstName }) : t(`agencyWhiteLabel.${variant}.heading`)}</Heading>
      <Text style={text.paragraph}>{t(`agencyWhiteLabel.${variant}.body`)}</Text>
      <Text style={text.paragraph}>
        {t.rich(`agencyWhiteLabel.${variant}.video`, {
          video: (chunks) => (
            <Link href={videoUrl} style={link}>
              {chunks}
            </Link>
          ),
        })}
      </Text>
      <Section style={cta}>
        <Button brand={brand} href={whiteLabelUrl}>{t("agencyWhiteLabel.button")}</Button>
      </Section>
      <Text style={text.footnote}>
        {t.rich("agencyWhiteLabel.footnote", {
          call: (chunks) => (
            <Link href={callUrl} style={link}>
              {chunks}
            </Link>
          ),
        })}
      </Text>
    </Layout>
  );
}

AgencyWhiteLabel.PreviewProps = {
  variant: "intro",
  firstName: "Ada",
  videoUrl: "https://www.youtube.com/watch?v=7ej7y-Ah6h8",
  thumbnailUrl: "https://i.ytimg.com/vi/7ej7y-Ah6h8/maxresdefault.jpg",
  whiteLabelUrl: "https://rerun.build/white-label",
  callUrl: "https://cal.com/rerun/agences",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies AgencyWhiteLabelProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};

const link: React.CSSProperties = {
  color: theme.text.muted,
  textDecoration: "underline",
};
