import { Suspense, useEffect, useMemo, useState } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useSearchParams } from "react-router-dom";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { selectCls, useCan } from "@/components/admin/kit";
import { fetchAiVisibility, fetchContentList, fetchSeoTopics, formatApiError, runAiVisibility } from "@/lib/adminApi";
import { useSeo } from "@/lib/seo/useSeo";
import { sampleAiRun } from "@/lib/seo/sample";
import { TOPICS_SNAPSHOT } from "@/lib/seo/topicsSnapshot";
import { DrillProvider } from "@/components/admin/seo/Drill";
import { SampleBadge } from "@/components/admin/seo/ui";
import Overview from "@/components/admin/seo/Overview";
import { StageHead } from "@/components/admin/Stage";
import { Segmented } from "@/components/admin/motion";

const views = {
  traffic: lazyWithRetry(() => import("@/components/admin/seo/Traffic")),
  keywords: lazyWithRetry(() => import("@/components/admin/seo/Keywords")),
  competitors: lazyWithRetry(() => import("@/components/admin/seo/Competitors")),
  ai: lazyWithRetry(() => import("@/components/admin/seo/AiSearch")),
  topics: lazyWithRetry(() => import("@/components/admin/seo/Topics")),
  content: lazyWithRetry(() => import("@/components/admin/seo/ContentPlan")),
  settings: lazyWithRetry(() => import("@/components/admin/seo/SeoSettings")),
};

const TABS = {
  overview: "Summary", traffic: "Traffic & pages", keywords: "Keywords", competitors: "Competitors",
  ai: "AI search (AEO/GEO)", topics: "Hot topics", content: "Content plan", settings: "Settings",
};

// Each role lands on the view it needs and sees its tabs first.
const PERSONAS = {
  leadership: { label: "Leadership", tabs: ["overview", "competitors", "traffic", "ai", "topics", "keywords", "content", "settings"], hint: "Share of search, growth vs competitors and where to invest. Click any number for the detail behind it." },
  marketer: { label: "Marketer", tabs: ["traffic", "competitors", "overview", "topics", "keywords", "ai", "content", "settings"], hint: "Traffic by product line and asset, competitor moves by country, and the hot topics to build campaigns around." },
  content: { label: "Content writer", tabs: ["content", "topics", "keywords", "ai", "traffic", "overview", "competitors", "settings"], hint: "What to refresh, what to write next, a brief for any keyword, and an audit of published content." },
  seo: { label: "SEO / AEO / GEO", tabs: ["keywords", "ai", "competitors", "traffic", "content", "topics", "overview", "settings"], hint: "Positions and movers, answer-box and AI-answer share, keyword gaps, cannibalisation and category demand." },
};

const store = {
  get: (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

export default function AdminSeo() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [persona, setPersona] = useState(() => store.get("solix_seo_persona", "leadership"));
  const [geo, setGeo] = useState(() => params.get("geo") || store.get("solix_seo_geo", "us"));
  const tab = TABS[params.get("tab")] ? params.get("tab") : PERSONAS[persona].tabs[0];
  const go = (t) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", t); return n; });
  const { status, config, setConfig, snap, sample, reason, loading, syncing, sync } = useSeo(geo);

  const [ai, setAi] = useState(null);
  const [aiRunning, setAiRunning] = useState(false);
  const [topics, setTopics] = useState(null);
  const [topicsBusy, setTopicsBusy] = useState(false);
  const [titles, setTitles] = useState([]);

  useEffect(() => { store.set("solix_seo_geo", geo); }, [geo]);
  useEffect(() => {
    if (!status) return;
    if (status.ai_last_run) fetchAiVisibility().then(setAi).catch(() => setAi(null));
    if (!status.missing) fetchSeoTopics().then((d) => setTopics({ ...d, live: true })).catch(() => {});
  }, [status]);
  useEffect(() => { fetchContentList({ page_size: 100 }).then((d) => setTitles((d.items || []).map((i) => i.title))).catch(() => {}); }, []);

  const aiView = useMemo(() => ai || sampleAiRun(config), [ai, config]);
  const topicView = topics || TOPICS_SNAPSHOT;

  const pickPersona = (p) => {
    setPersona(p);
    store.set("solix_seo_persona", p);
    go(PERSONAS[p].tabs[0]);
  };
  const runAi = async () => {
    setAiRunning(true);
    try {
      const run = await runAiVisibility();
      setAi(await fetchAiVisibility().catch(() => run));
      toast.success("AI answer check finished.");
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setAiRunning(false);
    }
  };
  const refreshTopics = async () => {
    setTopicsBusy(true);
    try { setTopics({ ...(await fetchSeoTopics(true)), live: true }); } catch (e) { toast.error(formatApiError(e)); } finally { setTopicsBusy(false); }
  };

  const View = views[tab];
  const synced = status?.synced?.[geo];
  const brand = config.brand || "Solix";

  return (
    <div data-testid="admin-seo">
      <StageHead title="Search & AI visibility" sub={`How people and AI answers find us, next to the companies we compete with. ${config.domain}${config.live_domain ? ` → ${config.live_domain}` : ""}`}
        actions={<>
          {sample ? <SampleBadge reason={reason} /> : snap && <span className="rounded-md border border-emerald-400/30 px-2 text-[13px] leading-[22px] text-emerald-200" title={`Synced ${new Date(synced || snap.fetched_at).toLocaleString()}`}>Live · Semrush</span>}
          <select value={geo} onChange={(e) => setGeo(e.target.value)} className={selectCls} aria-label="Country" data-testid="seo-geo">
            {config.geos.map((g) => <option key={g.code} value={g.code}>{g.label}</option>)}
          </select>
          {status?.semrush && can("manage") && <Button variant="outline" size="sm" onClick={sync} disabled={syncing} data-testid="seo-sync">{syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} {syncing ? "Syncing…" : synced ? "Sync again" : "Sync from Semrush"}</Button>}
        </>}>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted-foreground">View as</span>
          <Segmented options={Object.entries(PERSONAS).map(([key, p]) => ({ key, label: p.label }))} value={persona} onChange={pickPersona} layoutId="seo-persona" label="View as" testIdPrefix="seo-persona" />
          <span className="text-sm text-muted-foreground">{PERSONAS[persona].hint}</span>
        </div>
        <div className="mt-3"><Segmented layoutId="seo-tab" label="SEO sections" value={tab} onChange={go} testIdPrefix="seo-tab" options={PERSONAS[persona].tabs.map((key) => ({ key, label: TABS[key] }))} /></div>
      </StageHead>
      {sample && (
        <div className="mb-5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-200" role="note" data-testid="seo-sample-note">
          <p className="font-medium">Sample data. None of these numbers are {brand}'s.</p>
          <p className="mt-0.5">They show how the page will look for {config.geos.find((g) => g.code === geo)?.label}. {reason} Don't quote or share them.</p>
        </div>
      )}

      <div>
        {loading || !snap ? (
          <div className="grid h-64 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <DrillProvider snap={snap} sample={sample}>
            <Suspense fallback={<div className="min-h-[40vh]" aria-busy="true" />}>
              {tab === "overview" && <Overview snap={snap} ai={aiView} go={go} />}
              {tab === "traffic" && <View snap={snap} brand={brand} />}
              {tab === "keywords" && <View snap={snap} brand={brand} />}
              {tab === "competitors" && <View snap={snap} go={go} />}
              {tab === "ai" && <View snap={snap} ai={aiView} aiSample={!ai} aiConnected={!!status?.ai} running={aiRunning} onRun={runAi} canRun={can("editContent") || can("manage")} />}
              {tab === "topics" && <View snap={snap} data={topicView} live={!!topics} refreshing={topicsBusy} onRefresh={refreshTopics} titles={titles} canDeep={can("editContent") || can("manage")} />}
              {tab === "content" && <View snap={snap} topics={topicView} />}
              {tab === "settings" && <View config={config} status={status} onSaved={setConfig} canEdit={can("manage")} />}
            </Suspense>
          </DrillProvider>
        )}
      </div>
    </div>
  );
}
