// Which website a visitor journey happened on. MarkHub tracks two: the live www.solix.com (WordPress, through the
// /api/markhub.js tag) and this prototype site (lib/intent.js). Each journey step carries its site and the address of
// the page on that site (solix-backend tracking_sites.py), and this panel shows whether each site's tracking arrives.
import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Panel, fmtDateTime } from "@/components/admin/kit";
import { fetchTrackingSites, formatApiError } from "@/lib/adminApi";
import { cn } from "@/lib/utils";

// Content types (solix-backend site_map.py CONTENT_TYPES) and buying stages, as people read them.
export const CONTENT_LABELS = {
  product: "Product page", solution: "Solution page", industry: "Industry page", answer: "Answer page", "kb-article": "KB article",
  article: "Article", glossary: "Glossary", "leadership-lesson": "Leadership lesson", press: "Press / news", "white-paper": "White paper",
  datasheet: "Datasheet", "case-study": "Case study", ebook: "eBook", webinar: "On-demand webinar", "upcoming-webinar": "Upcoming webinar",
  "analyst-report": "Analyst report", video: "Video", podcast: "Podcast", documentation: "Documentation", infographic: "Infographic",
  resource: "Resource", contact: "Contact / demo page", trial: "Trial page", event: "Event", services: "Services", company: "Company page",
  careers: "Careers", legal: "Legal", page: "Page",
};
export const STAGE_NAMES = { awareness: "Awareness", consideration: "Consideration", decision: "Decision", none: "—" };
const STAGE_TONE = { awareness: "text-sky-300", consideration: "text-violet-300", decision: "text-amber-300" };

/** The kind of content a step was about, coloured by the buying stage it suggests. */
export const ContentChip = ({ type, stage, className }) => (type ? (
  <span className={cn("inline-flex shrink-0 items-center rounded-md bg-line/[0.06] px-1.5 py-px text-[10px]", STAGE_TONE[stage] || "text-muted-foreground", className)}
    title={stage ? `${STAGE_NAMES[stage] || stage} stage` : undefined}>
    {CONTENT_LABELS[type] || type}
  </span>
) : null);

export const SITE_LABELS = { "solix.com": "solix.com", prototype: "Prototype", sandbox: "Sandbox" };
const SITE_TONE = {
  "solix.com": "border-teal/40 text-teal",
  prototype: "border-line/20 text-muted-foreground",
  sandbox: "border-amber-400/40 text-amber-300",
};

/** A small tag naming the site a step or page belongs to. */
export const SiteBadge = ({ site, className }) => (site ? (
  <span className={cn("inline-flex shrink-0 items-center rounded-full border px-1.5 py-px font-mono text-[9px] uppercase tracking-wider", SITE_TONE[site] || SITE_TONE.prototype, className)}
    title={site === "solix.com" ? "Recorded on www.solix.com" : site === "sandbox" ? "Recorded on a sandbox or test copy (internal)" : "Recorded on the prototype site"}>
    {SITE_LABELS[site] || site}
  </span>
) : null);

/** A page path that opens the page on the site it was read on, when MarkHub knows its address. */
export const PageLink = ({ url, children, className }) => (url ? (
  <a href={url} target="_blank" rel="noreferrer" className={cn("hover:text-teal hover:underline", className)}>{children}</a>
) : <span className={className}>{children}</span>);

const STATUS = {
  live: { dot: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]", text: "Receiving" },
  quiet: { dot: "bg-amber-400", text: "Quiet for over a day" },
  never: { dot: "bg-line/30", text: "Nothing received yet" },
};

const Num = ({ label, value }) => (
  <div><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{label}</p><p className="font-display text-base text-foreground">{(value ?? 0).toLocaleString()}</p></div>
);

/** Dashboard panel: per website, is MarkHub receiving its journeys, and the most viewed pages on each in the window. */
export function TrackingBySite({ topPages = [], contentTypes = [], className }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = () => {
    setLoading(true);
    fetchTrackingSites().then((d) => { setData(d); setError(null); }).catch((e) => setError(formatApiError(e))).finally(() => setLoading(false));
  };
  useEffect(load, []);

  return (
    <Panel title="Tracking by site" sub="Visitor journeys MarkHub receives from www.solix.com and the prototype site" className={className} testId="panel-sites"
      action={<button type="button" onClick={load} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" aria-label="Check again">
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Check</button>}>
      {error && <p className="text-sm text-muted-foreground">{error}</p>}
      {!data && !error && <p className="py-4 text-sm text-muted-foreground">Checking…</p>}
      <div className="space-y-4">
        {(data?.sites || []).map((s) => {
          const st = STATUS[s.status] || STATUS.never;
          const host = s.hosts?.[0];
          return (
            <div key={s.site} className="rounded-xl border border-line/[0.07] p-4" data-testid={`site-${s.site}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("h-2 w-2 rounded-full", st.dot)} aria-hidden="true" />
                <span className="font-medium text-foreground">{s.label}</span>
                <span className="text-xs text-muted-foreground">{st.text}{s.last_at ? ` · last beacon ${fmtDateTime(s.last_at)}` : ""}</span>
                {host?.tag && <span className="ml-auto font-mono text-[10px] text-muted-foreground">tag {host.tag}</span>}
              </div>
              {s.status !== "never" && (
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <Num label="Events 24h" value={s.events_24h} />
                  <Num label="Events 7d" value={s.events_7d} />
                  <Num label="Visitors 7d" value={s.visitors_7d} />
                  <Num label="Leads w/ journey" value={s.leads_with_journey} />
                  {"forms_7d" in s && <Num label="Form copies 7d" value={s.forms_7d} />}
                </div>
              )}
              {s.hint && <p className="mt-3 break-words text-xs leading-relaxed text-muted-foreground">{s.hint}</p>}
            </div>
          );
        })}
      </div>
      {data?.jessica && (
        <div className="mt-4 rounded-xl border border-line/[0.07] p-4" data-testid="site-jessica">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("h-2 w-2 rounded-full", data.jessica.last_at ? STATUS.live.dot : STATUS.never.dot)} aria-hidden="true" />
            <span className="font-medium text-foreground">Jessica assistant (nextlevel.ai)</span>
            <span className="text-xs text-muted-foreground">{data.jessica.last_at ? `last conversation ${fmtDateTime(data.jessica.last_at)}` : "No conversations received yet"}</span>
          </div>
          {data.jessica.last_at && (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Num label="Conversations 7d" value={data.jessica.conversations_7d} />
              <Num label="Leads 7d" value={data.jessica.leads_7d} />
            </div>
          )}
          {data.jessica.hint && <p className="mt-3 break-words text-xs leading-relaxed text-muted-foreground">{data.jessica.hint}</p>}
        </div>
      )}
      {contentTypes.length > 0 && (
        <>
          <p className="mb-2 mt-6 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Content read in this period, by type</p>
          <ul className="divide-y divide-line/5 text-sm" data-testid="content-types">
            {contentTypes.slice(0, 12).map((c) => (
              <li key={`${c.site}|${c.type}`} className="flex items-center gap-2 py-1.5">
                <SiteBadge site={c.site} />
                <ContentChip type={c.type} stage={c.stage} />
                <span className="ml-auto font-mono text-xs text-muted-foreground">{[c.views ? `${c.views} ${c.views === 1 ? "view" : "views"}` : null, c.downloads ? `${c.downloads} ${c.downloads === 1 ? "download" : "downloads"}` : null].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {topPages.length > 0 && (
        <>
          <p className="mb-2 mt-6 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Most viewed pages in this period</p>
          <ul className="divide-y divide-line/5 text-sm">
            {topPages.map((p) => (
              <li key={`${p.site}|${p.path}`} className="flex items-center gap-2 py-1.5">
                <SiteBadge site={p.site} />
                <PageLink url={p.url} className="min-w-0 flex-1 truncate">{p.path}{p.url && <ExternalLink className="ml-1 inline h-3 w-3 opacity-60" />}</PageLink>
                <span className="font-mono text-xs text-muted-foreground">{p.views}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
