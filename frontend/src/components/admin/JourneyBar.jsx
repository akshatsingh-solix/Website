// The EchoLocate journey as a stepper above every journey screen (Radar, Outbound, Leads, the Journey page):
// where this screen sits, what comes before and after, and where a person is needed. Each step opens the
// screen where that stage's work happens.
import { Link } from "react-router-dom";
import { ChevronRight, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { STAGES, badgeCount } from "@/components/admin/nav";

export function JourneyBar({ current, badges }) {
  const idx = STAGES.findIndex((s) => s.key === current);
  return (
    <nav aria-label="EchoLocate journey" className="mb-6 -mt-2 overflow-x-auto [scrollbar-width:none]" data-testid="journey-bar">
      <ol className="flex min-w-max items-center gap-1 rounded-2xl border border-line/[0.07] bg-line/[0.02] p-1">
        {STAGES.map((s, i) => {
          const here = s.key === current;
          const done = idx >= 0 && i < idx;
          const n = s.badge ? badgeCount(badges, s.badge) : 0;
          return (
            <li key={s.key} className="flex items-center">
              <Link
                to={s.to}
                aria-current={here ? "step" : undefined}
                data-testid={`journey-step-${s.key}`}
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs transition-colors",
                  here ? "bg-background text-foreground shadow-[0_1px_0_rgba(255,255,255,0.06),0_6px_20px_-12px_rgba(0,0,0,0.6)] ring-1 ring-line/10" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("grid h-5 w-5 place-items-center rounded-full border font-mono text-[10px]",
                  here ? "border-primary bg-primary text-white" : done ? "border-primary/40 text-primary-ink" : "border-line/20")}>{s.n}</span>
                <span className="whitespace-nowrap">{s.title}</span>
                {n > 0 && <span className="rounded-full bg-primary/90 px-1.5 font-mono text-[10px] text-white" title={`${n} waiting on a person`}>{n}</span>}
              </Link>
              {i < STAGES.length - 1 && <ChevronRight className="mx-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/40" aria-hidden="true" />}
            </li>
          );
        })}
        <li className="ml-1 flex items-center border-l border-line/10 pl-2">
          <Link to="/admin/pipeline" className={cn("flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs transition-colors", current === "all" ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            title="Closed outcomes re-weight scoring every Monday. Open the whole journey.">
            <Repeat className="h-3.5 w-3.5" /> Learn · whole journey
          </Link>
        </li>
      </ol>
    </nav>
  );
}
