"use client";

import { ConnectAccounts } from "@/app/connections/connect-accounts";
import { useConnections } from "@/app/connections/use-connections";
import { AccountData } from "@/app/settings/account-data";
import { PlanForm } from "@/app/settings/plan-form";
import { ProductFeedback } from "@/app/settings/product-feedback";
import { Section } from "@/app/settings/section";
import { ErrorNotice } from "@/components/ui/error-notice";
import { StatusMessage } from "@/components/ui/status-message";
import { useConstraints } from "@/components/use-constraints";
import { EMPTY_CONSTRAINTS } from "@/lib/constraints";

export function Settings() {
  const { constraints, query } = useConstraints();
  const connections = useConnections();
  return (
    <div className="flex flex-col gap-14">
      <Section id="plan" title="Your plan">
        {query.error ? (
          <ErrorNotice
            error={query.error}
            heading="Your plan did not load"
            message="Try again."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : constraints === undefined ? (
          <StatusMessage tone="loading">Loading…</StatusMessage>
        ) : (
          <PlanForm initial={constraints ?? EMPTY_CONSTRAINTS} />
        )}
      </Section>
      <Section
        id="accounts"
        title="Chess accounts"
        description="Mainline reads your public games and ratings. It never asks for a password."
      >
        <ConnectAccounts connections={connections} />
      </Section>
      <Section id="feedback" title="Feedback">
        <ProductFeedback />
      </Section>
      <AccountData />
    </div>
  );
}
