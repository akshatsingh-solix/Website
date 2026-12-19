// Where pipeline comes from (GET /admin/home → data.lead_flow, built by crm.lead_flow): inbound leads from MarkHub,
// then contacts and deals from the CRM, grouped by source, and where each source stands today.
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { Panel } from "@/components/admin/kit";
import { money } from "@/components/admin/crmKit";

const num = (n) => (n == null ? "–" : Number(n).toLocaleString());

function Funnel({ steps }) {
  const top = Math.max(1, ...steps.map((s) => s.n || 0));
  return (
    <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="lead-flow-funnel">
      {steps.map((s, i) => (
        <li key={s.key} className="rounded-xl border border-line/10 p-3">
          <p className="text-xs text-muted-foreground">{s.label}</p>
          <p className="mt-1 font-display text-xl tabular-nums">{num(s.n)}</p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-line/10">
            <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${Math.max(3, (100 * (s.n || 0)) / top)}%` }}
              transition={{ duration: 0.6, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function LeadFlow({ flow }) {
  if (!flow) return null;
  const rows = flow.sources || [];
  const top = Math.max(1, ...rows.map((r) => (r.open_amount || 0) + (r.won_amount || 0)));
  const t = flow.totals || {};
  return (
    <Panel title="Where pipeline comes from" testId="home-lead-flow"
      sub={`Last ${flow.days === 365 ? "12 months" : `${flow.days} days`}: ${flow.with_leads ? "inbound leads from MarkHub, " : ""}contacts and deals from the CRM, by source`}
      action={<Link to="/admin/crm/reports?tab=builder" className="text-xs text-primary-ink hover:underline">Build a report</Link>}>
      <Funnel steps={flow.funnel || []} />
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm" data-testid="lead-flow-table">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-normal">Source</th>
              {flow.with_leads && <th className="py-2 pr-3 text-right font-normal">Leads</th>}
              <th className="py-2 pr-3 text-right font-normal">CRM contacts</th>
              <th className="py-2 pr-3 text-right font-normal">Deals created</th>
              <th className="w-[28%] py-2 pr-3 font-normal">Open pipeline and won</th>
              <th className="py-2 text-right font-normal">Win rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/5">
            {rows.map((r) => (
              <tr key={r.family} title={r.labels?.map((l) => `${l.label}: ${l.n}`).join("\n")}>
                <td className="py-2 pr-3">
                  <span className={r.family === "Not recorded" ? "text-muted-foreground" : ""}>{r.family}</span>
                  {r.labels?.length > 0 && <span className="block truncate text-[11px] text-muted-foreground">{r.labels.slice(0, 3).map((l) => l.label).join(", ")}</span>}
                </td>
                {flow.with_leads && <td className="py-2 pr-3 text-right tabular-nums">{num(r.leads)}{r.mqls ? <span className="block text-[11px] text-muted-foreground">{num(r.mqls)} qualified</span> : null}</td>}
                <td className="py-2 pr-3 text-right tabular-nums">{num(r.contacts)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{num(r.deals)}{r.deal_amount ? <span className="block text-[11px] text-muted-foreground">{money(r.deal_amount)}</span> : null}</td>
                <td className="py-2 pr-3">
                  <div className="flex h-2 overflow-hidden rounded-full bg-line/10" aria-hidden>
                    <div className="h-full bg-primary" style={{ width: `${(100 * (r.open_amount || 0)) / top}%` }} />
                    <div className="h-full bg-emerald-500" style={{ width: `${(100 * (r.won_amount || 0)) / top}%` }} />
                  </div>
                  <span className="mt-1 block text-[11px] text-muted-foreground tabular-nums">{money(r.open_amount)} open ({num(r.open_count)}) · {money(r.won_amount)} won ({num(r.won_count)})</span>
                </td>
                <td className="py-2 text-right tabular-nums">{r.win_rate == null ? "–" : `${r.win_rate}%`}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line/10 font-medium">
              <td className="py-2 pr-3">Total</td>
              {flow.with_leads && <td className="py-2 pr-3 text-right tabular-nums">{num(t.leads)}</td>}
              <td className="py-2 pr-3 text-right tabular-nums">{num(t.contacts)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{num(t.deals)}</td>
              <td className="py-2 pr-3 text-xs tabular-nums">{money(t.open_amount)} open · {money(t.won_amount)} won</td>
              <td className="py-2 text-right tabular-nums">{t.win_rate == null ? "–" : `${t.win_rate}%`}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        <span className="mr-1 inline-block h-2 w-2 rounded-full bg-primary align-middle" /> Open pipeline today
        <span className="ml-3 mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500 align-middle" /> Won in the period.
        {flow.recorded_pct != null && flow.recorded_pct < 90 && ` Only ${flow.recorded_pct}% of new deals have a source in the CRM: filling it in sharpens this view.`}
      </p>
    </Panel>
  );
}
