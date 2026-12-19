// Sol for CRM settings (GET/PUT /admin/crm/copilot/settings): on or off, and which AI providers may answer. Shown in
// Sol › Control and, for an admin, right in the "Sol for CRM is not ready" card so it can be fixed where it is noticed.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { selectCls } from "@/components/admin/kit";
import { fetchCopilotSettings, formatApiError, saveCopilotSettings } from "@/lib/adminApi";

export const CopilotSettings = ({ canEdit, onSaved, compact }) => {
  const [s, setS] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchCopilotSettings().then((r) => { setS(r); setDraft({ enabled: r.enabled, privacy: r.privacy }); }).catch(() => setS({ error: true }));
  }, []);
  if (!s) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  if (s.error) return <p className="text-xs text-muted-foreground">Sol for CRM settings are not available on this server yet.</p>;
  const changed = draft.enabled !== s.enabled || draft.privacy !== s.privacy;
  const save = async () => {
    setBusy(true);
    try {
      const r = await saveCopilotSettings(draft);
      setS(r); setDraft({ enabled: r.enabled, privacy: r.privacy });
      if (r.ready) toast.success("Sol for CRM is ready"); else toast.message(r.message || "Saved. Sol for CRM still has no provider that may answer.");
      onSaved?.(r);
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <div className={compact ? "mt-3 space-y-3" : "space-y-3"} data-testid="crm-copilot-settings">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Sol for CRM on</span>
        <Switch checked={draft.enabled} disabled={!canEdit} onCheckedChange={(v) => setDraft((d) => ({ ...d, enabled: v }))} />
      </label>
      <div className="flex flex-col gap-1 text-sm sm:flex-row sm:items-center sm:justify-between">
        <span>Which AI providers may read CRM data</span>
        <select className={selectCls} value={draft.privacy} disabled={!canEdit} onChange={(e) => setDraft((d) => ({ ...d, privacy: e.target.value }))} data-testid="crm-copilot-privacy">
          <option value="private_only">Private providers only</option>
          <option value="any">Any provider set up for Sol</option>
        </select>
      </div>
      <p className="text-xs text-muted-foreground">
        {draft.privacy === "any"
          ? "Deal, account and contact details go to whichever provider Sol uses (for example Groq, Gemini or OpenRouter). Free tiers of some providers may keep prompts or use them for training."
          : "Only providers marked private answer: OpenAI's API, your own local model or a custom endpoint. Mark one private in Sol › Control › Who answers."}
      </p>
      <p className="text-xs text-muted-foreground">
        {s.answer_chain?.length ? <>Answers now come from: <span className="font-mono">{s.answer_chain.slice(0, 4).join(", ")}{s.answer_chain.length > 4 ? "…" : ""}</span></> : "No provider may answer with the saved settings."}
      </p>
      {canEdit ? (
        <Button size="sm" onClick={save} disabled={busy || !changed} data-testid="crm-copilot-save">{busy && <Loader2 className="animate-spin" />} Save</Button>
      ) : <p className="text-xs text-muted-foreground">Only an admin can change this.</p>}
    </div>
  );
};
