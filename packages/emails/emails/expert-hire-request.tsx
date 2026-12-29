import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { MetaTable } from "../components/MetaTable";
import { Panel } from "../components/Panel";
import { strong } from "../components/rich";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface ExpertHireRequestProps {
  /** The public profile the request was sent from. */
  expertName: string;
  visitorName: string;
  visitorEmail: string;
  companyUrl?: string;
  message: string;
  appUrl: string;
  locale?: EmailLocale;
}

/** To the owners of an organization listed on the Experts page: someone wants to work with them. */
export default function ExpertHireRequest({ expertName, visitorName, visitorEmail, companyUrl, message, appUrl, locale }: ExpertHireRequestProps) {
  const t = emailTranslator(locale);
  return (
    <Layout preview={message} appUrl={appUrl} locale={locale}>
      <Heading style={text.heading}>{t("expertHireRequest.heading", { visitor: visitorName })}</Heading>
      <Text style={text.paragraph}>{t.rich("expertHireRequest.body", { expert: expertName, strong })}</Text>
      <Panel>{message}</Panel>
      <Section style={{ margin: "16px 0 0" }}>
        <MetaTable
          locale={locale}
          rows={[
            { label: t("expertHireRequest.email"), value: visitorEmail },
            ...(companyUrl ? [{ label: t("expertHireRequest.website"), value: companyUrl }] : []),
          ]}
        />
      </Section>
      <Text style={{ ...text.paragraph, margin: "16px 0 0" }}>{t("expertHireRequest.reply")}</Text>
    </Layout>
  );
}

ExpertHireRequest.PreviewProps = {
  expertName: "Studio Nova",
  visitorName: "Grace Hopper",
  visitorEmail: "grace@acme.com",
  companyUrl: "https://acme.com",
  message: "We would like a coworker that files our supplier invoices every week.\nCould you help us set it up in January?",
  appUrl: "https://app.rerun.build",
} satisfies ExpertHireRequestProps;
