import { Calculator } from "@/components/month/Calculator";
import { CompanyProvider } from "@/components/layout/CompanyProvider";
import { withCompany } from "@/lib/server/request";
import { getSettings, listEntries } from "@/lib/server/db";
import { companyContext } from "@/lib/server/request";
import { qontoEnabled } from "@/lib/bank/qonto";

export const dynamic = "force-dynamic";

export default async function Home() {
  return withCompany(() => {
    const ctx = companyContext();
    return (
      // key: switching company remounts the page with that company's state.
      <CompanyProvider value={ctx}>
        <Calculator key={ctx.current} initialSettings={getSettings()} initialEntries={listEntries()} qontoEnabled={qontoEnabled()} />
      </CompanyProvider>
    );
  });
}
