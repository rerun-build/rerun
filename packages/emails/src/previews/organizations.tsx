import { TRIAL_DAYS } from "@rerun/contracts";
import OrganizationCreditOut from "../../emails/organization-credit-out";
import OrganizationBilling from "../../emails/organization-billing";
import OrganizationTeamInvite from "../../emails/organization-team-invite";
import ExpertHireRequest from "../../emails/expert-hire-request";
import OrganizationCheckoutAbandoned from "../../emails/organization-checkout-abandoned";
import { type EmailPreview, APP_URL } from "./shared";

// An organization and the workspaces it runs: their credit, and what it pays Rerun.
export const ORGANIZATION_PREVIEWS: EmailPreview[] = [
  ...(["reminder", "lastCall"] as const).map((variant) => ({
    id: `organization-checkout-abandoned/${variant}`,
    group: "Before the free trial",
    label: { reminder: "An hour after the card was left", lastCall: "A day after the card was left" }[variant],
    element: (
      <OrganizationCheckoutAbandoned
        variant={variant}
        organizationName="Studio Nova"
        clientName="Globex"
        actionUrl={`${APP_URL}/organization/workspaces/new`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  })),
  {
    id: "organization-credit-out",
    group: "Organization credit",
    label: "One of its workspaces",
    element: (
      <OrganizationCreditOut
        workspaceName="Acme"
        consoleUrl={`${APP_URL}/organization`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-team-invite",
    group: "Organization team",
    label: "Invited to the team",
    element: <OrganizationTeamInvite {...OrganizationTeamInvite.PreviewProps} />,
  },
  {
    id: "expert-hire-request",
    group: "Organization profile",
    label: "A request from its Expert profile",
    element: <ExpertHireRequest {...ExpertHireRequest.PreviewProps} />,
  },
  {
    id: "organization-billing/welcome",
    group: "Organization billing",
    label: "Welcome",
    element: (
      <OrganizationBilling
        kind="welcome"
        organizationName="Nordlys"
        trialDays={TRIAL_DAYS}
        actionUrl={`${APP_URL}/organization`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-billing/trialStarted",
    group: "Organization billing",
    label: "Free trial started",
    element: (
      <OrganizationBilling
        kind="trialStarted"
        organizationName="Nordlys"
        clientName="Globex"
        trialDays={TRIAL_DAYS}
        workspaces={10}
        amountLabel="$190.00"
        trialEndLabel="5 January 2027"
        actionUrl={`${APP_URL}/organization/workspaces/7`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-billing/paymentFailed",
    group: "Organization billing",
    label: "Payment declined",
    element: (
      <OrganizationBilling
        kind="paymentFailed"
        organizationName="Nordlys"
        amountLabel="$150.00"
        actionUrl={`${APP_URL}/organization/billing`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-billing/suspended",
    group: "Organization billing",
    label: "Suspended",
    element: (
      <OrganizationBilling
        kind="suspended"
        organizationName="Nordlys"
        deletionLabel="28 February 2027"
        actionUrl={`${APP_URL}/organization/billing`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-billing/deletion",
    group: "Organization billing",
    label: "Deletion notice",
    element: (
      <OrganizationBilling
        kind="deletion"
        organizationName="Nordlys"
        deletionLabel="28 February 2027"
        actionUrl={`${APP_URL}/organization/billing`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "organization-billing/apps-pack",
    group: "Organization billing",
    label: "Apps pack bought",
    element: <OrganizationBilling kind="appsPack" organizationName="Nordlys" actionUrl={`${APP_URL}/organization/apps`} appUrl={APP_URL} />,
  },
  {
    id: "organization-billing/top-up-bought",
    group: "Organization billing",
    label: "Auto top-up: workspaces bought",
    element: <OrganizationBilling kind="topUpBought" organizationName="Nordlys" workspaces={20} addedWorkspaces={10} amountLabel="$54.84" monthlyLabel="$360.00" actionUrl={`${APP_URL}/organization/billing`} appUrl={APP_URL} />,
  },
  {
    id: "organization-billing/top-up-refused",
    group: "Organization billing",
    label: "Auto top-up: card refused",
    element: <OrganizationBilling kind="topUpRefused" organizationName="Nordlys" actionUrl={`${APP_URL}/organization/billing`} appUrl={APP_URL} />,
  },
  {
    id: "organization-billing/top-up-limit",
    group: "Organization billing",
    label: "Auto top-up: limit reached",
    element: <OrganizationBilling kind="topUpLimit" organizationName="Nordlys" workspaces={100} actionUrl={`${APP_URL}/organization/billing`} appUrl={APP_URL} />,
  },
];
