import { requireAuth } from "@/lib/auth";
import { ButtonLink, PageHeader } from "@/components/ui";
import { ImportForm } from "./import-form";

export default async function ImportCustomersPage() {
  const auth = await requireAuth("manager");
  return (
    <>
      <PageHeader
        title="Import customers"
        subtitle="Move your customers and their points here from another loyalty program."
        actions={
          <ButtonLink href="/dashboard/customers" variant="secondary">
            Back to customers
          </ButtonLink>
        }
      />
      <ImportForm currency={auth.org.currency} rewardThreshold={auth.org.rewardThreshold} rewardValueCents={auth.org.rewardValueCents} />
    </>
  );
}
