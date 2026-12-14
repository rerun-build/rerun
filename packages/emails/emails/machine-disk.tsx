import { Heading, Section, Text } from "@react-email/components";
import type { Brand } from "@rerun/contracts";
import { Button } from "../components/Button";
import { Layout } from "../components/Layout";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

/** The ways a workspace that can buy them grows its disk, each price preformatted for the reader. */
export interface MachineDiskGrowth {
  storage: { gb: number; price: string };
  /** The bigger machines, by size, with what each adds to the plan. */
  machines: { size: "medium" | "large"; price: string }[];
}

export interface MachineDiskProps {
  /** Preformatted for the reader: "92 %", "19", "20". */
  percent: string;
  usedGb: string;
  totalGb: string;
  /** Absent where nothing can be bought: a trial, an organization, a self-hosted server. */
  grow?: MachineDiskGrowth;
  /** Billing, open on the machine and its storage. */
  billingUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * The disk of the machine past 90 %: what is full, how to free space, and, where it can be bought,
 * how to grow it, with the prices. Sent once a month at most.
 */
export default function MachineDisk({ percent, usedGb, totalGb, grow, billingUrl, appUrl, unsubscribeUrl, locale, brand }: MachineDiskProps) {
  const t = emailTranslator(locale, brand?.name);
  const usage = t("machineDisk.usage", { used: usedGb, total: totalGb });
  return (
    <Layout preview={usage} hero={{ variant: "info" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t("machineDisk.heading", { percent })}</Heading>
      <Text style={text.paragraph}>{usage}</Text>
      <Text style={text.paragraph}>{t("machineDisk.free")}</Text>
      {grow && (
        <>
          <Text style={{ ...text.paragraph, marginBottom: 4 }}>{t("machineDisk.grow")}</Text>
          <Text style={{ ...text.paragraph, margin: "0 0 4px" }}>• {t("machineDisk.storageOption", { gb: grow.storage.gb, price: grow.storage.price })}</Text>
          {grow.machines.map(machine => (
            <Text key={machine.size} style={{ ...text.paragraph, margin: "0 0 4px" }}>
              • {t("machineDisk.machineOption", { size: machine.size, price: machine.price })}
            </Text>
          ))}
        </>
      )}
      <Section style={{ margin: "24px 0 0" }}>
        <Button brand={brand} href={grow ? billingUrl : appUrl}>{grow ? t("machineDisk.openBilling") : t("common.openRerun")}</Button>
      </Section>
    </Layout>
  );
}

MachineDisk.PreviewProps = {
  percent: "92%",
  usedGb: "19",
  totalGb: "20",
  grow: { storage: { gb: 50, price: "$10" }, machines: [{ size: "medium", price: "$20" }, { size: "large", price: "$70" }] },
  billingUrl: "https://app.rerun.build/?billing=storage",
  appUrl: "https://app.rerun.build",
} satisfies MachineDiskProps;
