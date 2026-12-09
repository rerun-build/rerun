import AccountSignedOut from "../../emails/account-signed-out";
import AgentNotification from "../../emails/agent-notification";
import RunFailed from "../../emails/run-failed";
import { alertSampleUrl } from "../../assets";
import { type EmailPreview, APP_URL, CREW, NOTIFICATION } from "./shared";

// What a coworker or its AI account tells its people: a question, a failed run, an account signed out.
export const COWORKER_ALERT_PREVIEWS: EmailPreview[] = [
  {
    id: "agent-notification/question",
    group: "Coworker notification",
    label: "Question",
    element: (
      <AgentNotification
        {...NOTIFICATION}
        agentName="Lead Scout"
        kind="question"
        message="I found two companies with the same name in Lyon. Which one is your client?"
        reason="You started this run."
        boardUrl={alertSampleUrl("question")}
      />
    ),
  },
  {
    id: "agent-notification/question-long",
    group: "Coworker notification",
    label: "Question, long",
    element: (
      <AgentNotification
        {...NOTIFICATION}
        agentName="Lead Scout"
        kind="question"
        message={
          "I went through the 40 companies of the list and two of them share the same name in Lyon: one sells kitchen equipment to restaurants, the other is a recruitment agency that opened in March.\n\nBoth have a founder active on LinkedIn and both match your filters, so I stopped before writing to either of them.\n\nWhich one is your client, and should I leave the other one out of the next searches too?"
        }
        reason="You started this run."
        boardUrl={alertSampleUrl("question")}
      />
    ),
  },
  {
    id: "agent-notification/approval",
    group: "Coworker notification",
    label: "Approval",
    element: (
      <AgentNotification
        {...NOTIFICATION}
        agentName="Blog Writer"
        kind="approval"
        message="Publish the post of the day on LinkedIn"
        reason="You started this run."
        boardUrl={alertSampleUrl("approval")}
      />
    ),
  },
  {
    id: "agent-notification/connector",
    group: "Coworker notification",
    label: "App to connect",
    element: (
      <AgentNotification
        {...NOTIFICATION}
        agentName="Inbox Triage"
        kind="connector"
        app="Gmail"
        message="I need Gmail to sort the support inbox."
        reason="You follow Inbox Triage's scheduled tasks."
        boardUrl={alertSampleUrl("connector")}
      />
    ),
  },
  {
    id: "agent-notification/connector-unnamed",
    group: "Coworker notification",
    label: "App to connect, without its name or a capture",
    element: (
      <AgentNotification
        {...NOTIFICATION}
        portraitUrl={undefined}
        agentName="Inbox Triage"
        kind="connector"
        message="Set up an app"
      />
    ),
  },
  {
    id: "run-failed",
    group: "Run failed",
    label: "Stopped on an error",
    element: (
      <RunFailed
        {...NOTIFICATION}
        agentName="Weekly Report"
        message="The Google Sheets token expired."
        reason="You follow Weekly Report's scheduled tasks."
        boardUrl={alertSampleUrl("failed")}
      />
    ),
  },
  {
    id: "run-failed/no-capture",
    group: "Run failed",
    label: "Without a capture",
    element: (
      <RunFailed
        agentName="Weekly Report"
        message="The Google Sheets token expired."
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "account-signed-out/claude",
    group: "AI account stopped",
    label: "Claude signed out",
    element: (
      <AccountSignedOut
        kind="subscription"
        account="Claude"
        coworkers={CREW}
        workspaceName="Acme"
        reconnectUrl={`${APP_URL}/?reconnect=preview`}
        boardUrl={alertSampleUrl("claude")}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "account-signed-out/key",
    group: "AI account stopped",
    label: "Key refused, more coworkers than names",
    element: (
      <AccountSignedOut
        kind="key"
        account="Anthropic"
        coworkers={[...CREW, "Data Keeper", "Support Desk"]}
        workspaceName="Acme"
        reconnectUrl={`${APP_URL}/?reconnect=preview`}
        boardUrl={alertSampleUrl("key")}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "account-signed-out/unnamed",
    group: "AI account stopped",
    label: "Coworkers unknown, without a capture",
    element: (
      <AccountSignedOut
        kind="subscription"
        account="ChatGPT"
        coworkers={[]}
        workspaceName={null}
        reconnectUrl={`${APP_URL}/?reconnect=preview`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "account-signed-out/app",
    group: "AI account stopped",
    label: "An app of the Vault stopped working",
    element: (
      <AccountSignedOut
        kind="app"
        account="HubSpot"
        coworkers={["Lead Scout", "Weekly Report"]}
        workspaceName="Acme"
        reconnectUrl={`${APP_URL}/?vault=preview`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
];
