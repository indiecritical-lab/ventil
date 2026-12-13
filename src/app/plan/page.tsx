import { CompanyProvider } from "@/components/layout/CompanyProvider";
import { PlanView } from "@/components/plan/PlanView";
import { withCompany } from "@/lib/server/request";
import { getSettings, listEntries } from "@/lib/server/db";
import { listInvoices } from "@/lib/server/invoices";
import { companyContext } from "@/lib/server/request";
import { qontoEnabled } from "@/lib/bank/qonto";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  return withCompany(() => {
    const ctx = companyContext();
    return (
      <CompanyProvider value={ctx}>
        <PlanView
          key={ctx.current}
          initialSettings={getSettings()}
          entries={listEntries()}
          invoices={listInvoices()}
          qontoEnabled={qontoEnabled()}
        />
      </CompanyProvider>
    );
  });
}
