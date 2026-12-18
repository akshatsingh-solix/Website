// A sortable deal list with a filter box on every column, for drill-downs (Compare, Data health). Rows open the deal.
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { fmtDate, inputCls } from "@/components/admin/kit";
import { money } from "@/components/admin/crmKit";

const COLS = [
  ["name", "Deal"], ["company_name", "Account"], ["owner", "Rep"], ["stage_label", "Stage"], ["amount", "Amount", "money"], ["weighted_amount", "Weighted", "money"],
  ["close_date", "Close date", "date"], ["closed_on", "Closed", "date"], ["created_date", "Created", "date"], ["region", "Region"], ["pipeline", "Pipeline"], ["forecast_category", "Forecast"],
];

export const DealTable = ({ deals, onOpen, testId = "crm-drill-table" }) => {
  const [sort, setSort] = useState({ key: "amount", dir: -1 });
  const [filt, setFilt] = useState({});
  const rows = useMemo(() => {
    const f = Object.entries(filt).filter(([, v]) => v);
    const out = deals.filter((d) => f.every(([k, v]) => String(d[k] ?? "").toLowerCase().includes(v.toLowerCase())));
    const { key, dir } = sort;
    return out.sort((a, b) => {
      const x = a[key]; const y = b[key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [deals, filt, sort]);
  return (
    <div className="overflow-x-auto" data-testid={testId}>
      <table className="w-full min-w-[900px] text-sm">
        <thead>
          <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {COLS.map(([k, l, t]) => (
              <th key={k} className={cn("py-2 pr-2", t === "money" && "text-right")}>
                <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-foreground" onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? -s.dir : t === "money" ? -1 : 1 }))}>
                  {l}{sort.key === k && (sort.dir > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                </button>
              </th>
            ))}
          </tr>
          <tr>{COLS.map(([k, l]) => (
            <th key={k} className="pb-2 pr-2"><Input value={filt[k] || ""} onChange={(e) => setFilt({ ...filt, [k]: e.target.value })} placeholder="Filter" aria-label={`Filter ${l}`} className={cn(inputCls, "h-7 px-2 text-xs")} /></th>
          ))}</tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id} className="cursor-pointer border-t border-line/5 hover:bg-line/5" onClick={() => onOpen?.(d.id)}>
              {COLS.map(([k, , t]) => (
                <td key={k} className={cn("py-1.5 pr-2", t === "money" && "text-right tabular-nums", k === "name" && "max-w-[220px] truncate")}>
                  {t === "money" ? money(d[k]) : t === "date" ? (d[k] ? fmtDate(d[k]) : "—") : (d[k] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="py-4 text-sm text-muted-foreground">No deals match.</p>}
      <p className="mt-2 text-xs text-muted-foreground">{rows.length.toLocaleString()} of {deals.length.toLocaleString()} deals.</p>
    </div>
  );
};
