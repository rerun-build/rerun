import AppNotice from "../../emails/app-notice";
import BudgetExhausted from "../../emails/budget-exhausted";
import MachineDisk from "../../emails/machine-disk";
import RunAlert from "../../emails/run-alert";
import { alertSampleUrl } from "../../assets";
import { type EmailPreview, APP_URL, BILLING_URL } from "./shared";

// The machine of a workspace and what it spends: credits, disk, alerts set on runs, paid apps.
export const MACHINE_PREVIEWS: EmailPreview[] = [
  {
    id: "budget-exhausted",
    group: "Credits",
    label: "Monthly credit used up",
    element: (
      <BudgetExhausted
        resetLabel="1 December"
        creditsUrl={BILLING_URL}
        boardUrl={alertSampleUrl("credits")}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "budget-exhausted/no-reset",
    group: "Credits",
    label: "Top-up used up, without a capture",
    element: (
      <BudgetExhausted creditsUrl={BILLING_URL} appUrl={APP_URL} />
    ),
  },
  {
    id: "machine-disk/filling",
    group: "Machine disk",
    label: "80% full, storage to buy",
    element: (
      <MachineDisk
        level="filling"
        percent="84%"
        usedGb="17"
        totalGb="20"
        storage={{ gb: 50, price: "$10", url: `${APP_URL}/?billing=storage` }}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "machine-disk/nearly-full",
    group: "Machine disk",
    label: "95% full, nothing to buy",
    element: <MachineDisk level="nearlyFull" percent="96%" usedGb="20" totalGb="20" appUrl={APP_URL} />,
  },
  {
    id: "run-alert/failures",
    group: "Run alerts",
    label: "Failed runs add up",
    element: <RunAlert kind="failures" sentence="3 runs failed in the last 24 hours." url={`${APP_URL}/?notification=preview`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "run-alert/approvals",
    group: "Run alerts",
    label: "Approvals waiting",
    element: <RunAlert kind="approvals" sentence="2 requests have waited more than 4 hours." url={`${APP_URL}/?notification=preview`} appUrl={APP_URL} />,
  },
  {
    id: "app-notice",
    group: "Paid app",
    label: "News of a paid app",
    element: (
      <AppNotice
        appName="LinkedIn"
        message="The trial of LinkedIn ends tomorrow. Add a card to keep it connected."
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
];
