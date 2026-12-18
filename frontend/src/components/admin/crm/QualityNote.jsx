// The "based on N deals · M excluded" note every CRM figure carries (spec §11), from the server's `quality` block:
// {included, excluded:{reason:count}, excluded_total, assumed_usd, unconfirmed_lines, ambiguous_links, reasons?}.
// Click it to see why deals were left out and what in the counted deals is uncertain, with links to fix it.
import { Link } from "react-router-dom";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const REASONS = {
  duplicate: "Counted once (same Digiprise deal)", no_stage: "No stage recorded", legacy: "Created before the legacy cut-off",
  partner_pursuits: "Partner pursuits left out", overdue: "Open with a close date in the past (left out of open pipeline)",
  unconfirmed: "Not confirmed (account or product lines)",
};
const n = (v) => Number(v || 0).toLocaleString();

/** `quality`: the server block. `inPeriod`: deals inside the period, when the figure is for a period. */
export const QualityNote = ({ quality, className, inPeriod, testId = "crm-quality-note" }) => {
  if (!quality || quality.included == null) return null;
  const excluded = Object.entries(quality.excluded || {}).filter(([, v]) => v > 0);
  const left = quality.excluded_total ?? excluded.filter(([k]) => k !== "overdue").reduce((s, [, v]) => s + v, 0);
  const based = inPeriod ?? quality.in_period ?? quality.included;
  const flags = [
    ["assumed_usd", "Amounts with no currency, counted as US dollars", "/admin/crm/data"],
    ["unconfirmed_lines", "Deals whose product lines are not confirmed", "/admin/crm/data?queue=products"],
    ["ambiguous_links", "Deals on an unconfirmed account", "/admin/crm/data?queue=links"],
  ].filter(([k]) => quality[k] > 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground", className)} data-testid={testId}>
          <Info className="h-3.5 w-3.5" /> Based on {n(based)} deal{based === 1 ? "" : "s"}{left > 0 ? ` · ${n(left)} excluded` : ""}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 border-line/10 bg-background text-sm text-foreground">
        <p className="font-medium">How this figure was counted</p>
        <p className="mt-1 text-xs text-muted-foreground">{n(quality.included)} deals counted{inPeriod != null || quality.in_period != null ? `, ${n(based)} of them in the period` : ""}.</p>
        {excluded.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs">{excluded.map(([k, v]) => (
            <li key={k} className="flex justify-between gap-3"><span>{quality.reasons?.[k] || REASONS[k] || k}</span><span className="font-mono tabular-nums">{n(v)}</span></li>
          ))}</ul>
        )}
        {flags.length > 0 && (
          <>
            <p className="mt-3 text-xs font-medium">Counted, but not certain</p>
            <ul className="mt-1 space-y-1 text-xs">{flags.map(([k, label, to]) => (
              <li key={k} className="flex justify-between gap-3"><Link to={to} className="text-primary-ink hover:underline">{label}</Link><span className="font-mono tabular-nums">{n(quality[k])}</span></li>
            ))}</ul>
          </>
        )}
        <Link to="/admin/crm/data" className="mt-3 inline-block text-xs text-primary-ink hover:underline">Data health →</Link>
      </PopoverContent>
    </Popover>
  );
};
