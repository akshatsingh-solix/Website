// Reports: the report builder, the ready-made CRM analytics (overview, movement, compare) as templates, and saved reports.
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/admin/motion";
import { CrmFilters } from "@/components/admin/crmKit";
import { Compare, FILTER_KEYS, Movement, Overview, Reports } from "@/pages/admin/AdminCrm";
import { ReportBuilder } from "@/components/admin/crm/ReportBuilder";
import { useCrm } from "@/components/admin/crm/crmShared";

const TABS = [
  { key: "overview", label: "Revenue overview" }, { key: "builder", label: "Build a report" }, { key: "movement", label: "Pipeline movement" }, { key: "compare", label: "Compare" }, { key: "saved", label: "Saved reports" },
];

export default function CrmReports() {
  const { meta, openDeal, pipelineFilter, nonce } = useCrm();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "overview";
  const setParam = useCallback((obj) => {
    const next = new URLSearchParams(params);
    Object.entries(obj).forEach(([k, v]) => {
      const key = k === "tab" && v === "reports" ? "saved" : v;
      if (key) next.set(k, key); else next.delete(k);
    });
    setParams(next, { replace: true });
  }, [params, setParams]);
  const filters = useMemo(() => ({ ...pipelineFilter, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || null])) }), [params, pipelineFilter]);

  return (
    <div data-testid="crm-reports">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented layoutId="crm-report-tabs" value={tab} onChange={(t) => setParam({ tab: t === "overview" ? null : t })} options={TABS} testIdPrefix="crm-report" />
        {tab !== "saved" && <CrmFilters meta={meta} value={filters} onChange={setParam} />}
      </div>
      <div className="mt-6" key={`${tab}:${nonce}`}>
        {tab === "builder" && <ReportBuilder params={params} setParam={setParam} filters={filters} />}
        {tab === "overview" && <Overview filters={filters} openDeal={openDeal} />}
        {tab === "movement" && <Movement filters={filters} openDeal={openDeal} />}
        {tab === "compare" && <Compare meta={meta} filters={filters} />}
        {tab === "saved" && <Reports meta={meta} filters={filters} setParam={setParam} />}
      </div>
    </div>
  );
}
