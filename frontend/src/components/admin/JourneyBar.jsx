// The EchoLocate journey as a stepper above every journey screen (Radar, Outbound, Leads, the Journey page):
// where this screen sits, what comes before and after, and where a person is needed. Each step opens the
// screen where that stage's work happens.
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { EASE } from "@/components/admin/motion";
import { STAGES, badgeCount } from "@/components/admin/nav";

export function JourneyBar({ current, badges }) {
  const idx = STAGES.findIndex((s) => s.key === current);
  return (
    <nav aria-label="EchoLocate journey" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0" data-testid="journey-bar">
      <ol className="flex min-w-max items-center">
        {STAGES.map((s, i) => {
          const here = s.key === current;
          const done = idx >= 0 && i < idx;
          const n = s.badge ? badgeCount(badges, s.badge) : 0;
          return (
            <li key={s.key} className="flex items-center">
              {i > 0 && (
                <span className="relative mx-1 h-px w-4 bg-line/20 xl:w-6" aria-hidden="true">
                  {(done || here) && <span className="mh-grow-x absolute inset-0 bg-[#4aa8dc]" style={{ "--i": i * 2 }} />}
                </span>
              )}
              <Link
                to={s.to}
                aria-current={here ? "step" : undefined}
                data-testid={`journey-step-${s.key}`}
                className={cn("flex h-9 items-center gap-2 rounded-full pl-1 pr-3 text-sm transition-colors hover:bg-white/[0.07] [@media(pointer:coarse)]:h-11",
                  here ? "font-medium text-white" : "text-muted-foreground hover:text-white")}
              >
                <span className={cn("relative grid h-6 w-6 place-items-center rounded-full text-[13px] tabular-nums", here ? "text-[#1b2400]" : done ? "bg-[#4aa8dc]/20 text-[#8fd0f2]" : "border border-line/20")}>
                  {here && <motion.span layoutId="journey-here" className="absolute inset-0 rounded-full bg-[#beee33]" transition={{ duration: 0.45, ease: EASE }} />}
                  <span className="relative">{s.n}</span>
                </span>
                <span className="whitespace-nowrap">{s.title}</span>
                {n > 0 && <span className="min-w-[24px] rounded-full bg-white/[0.14] px-2 text-center text-[13px] leading-5 text-white" title={`${n} waiting on a person`}>{n}</span>}
              </Link>
            </li>
          );
        })}
        <li className="flex items-center">
          <span className="mx-1 h-px w-4 bg-line/20 xl:w-6" aria-hidden="true" />
          <Link to="/admin/pipeline" className={cn("flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm transition-colors hover:bg-white/[0.07] [@media(pointer:coarse)]:h-11", current === "all" ? "text-white" : "text-muted-foreground hover:text-white")}
            title="Closed outcomes re-weight scoring every Monday. Open the whole journey.">
            <Repeat className="h-3.5 w-3.5" strokeWidth={1.5} /> Learn · whole journey
          </Link>
        </li>
      </ol>
    </nav>
  );
}
