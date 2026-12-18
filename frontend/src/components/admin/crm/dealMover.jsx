// Moving a deal between stages, the same way everywhere (board, list, deal page): optimistic, saved through
// POST /deals/{id}/move, then an Undo toast that shows the change in weighted value. Won and lost ask for a reason
// first; a stage that needs product lines (422 lines_required) opens the line-items dialog instead.
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { fetchCrmDeal, formatApiError, moveCrmDeal, patchCrmDeal } from "@/lib/adminApi";
import { undoToast } from "@/components/admin/ui";
import { CloseDialog, LinesDialog, errorCode, signedMoney } from "@/components/admin/crm/crmShared";

const CLOSED = new Set(["won", "lost", "no_opp"]);

/**
 * `apply(dealId, patch)` updates the screen (a partial deal row), `onSaved(row)` takes the server's row after a
 * save. Returns `move(deal, stage)` and the dialogs to render.
 */
export const useDealMover = ({ apply, onSaved, stages = [], approvalPct }) => {
  const [closing, setClosing] = useState(null); // { deal, outcome }
  const [lining, setLining] = useState(null); // { deal (full), stage, before }
  const stagesRef = useRef(stages);
  stagesRef.current = stages;
  const label = (key) => stagesRef.current.find((s) => s.key === key)?.label || key;
  const groupOf = (key) => stagesRef.current.find((s) => s.key === key)?.group || (CLOSED.has(key) ? key : "open");

  const undoMove = useCallback((deal, back) => async () => {
    apply?.(deal.id, { stage: back.stage, stage_label: back.stage_label, stage_group: back.stage_group, weighted_amount: back.weighted_amount });
    const r = await moveCrmDeal(deal.id, { stage: back.stage });
    onSaved?.(r.deal);
  }, [apply, onSaved]);

  const doMove = useCallback(async (deal, stage, extra = {}) => {
    const back = { stage: deal.stage, stage_label: deal.stage_label, stage_group: deal.stage_group, weighted_amount: deal.weighted_amount };
    apply?.(deal.id, { stage, stage_label: label(stage), stage_group: groupOf(stage) });
    try {
      const r = await moveCrmDeal(deal.id, { stage, ...(extra.reason ? { reason: extra.reason } : {}) });
      let row = r.deal;
      if (extra.close_date && CLOSED.has(stage) && extra.close_date !== row.close_date) {
        try { row = { ...row, close_date: (await patchCrmDeal(deal.id, { close_date: extra.close_date })).deal?.close_date || extra.close_date }; } catch { /* the move stands */ }
      }
      onSaved?.(row);
      undoToast(`Moved to ${r.stage_label || label(stage)} · weighted ${signedMoney(r.weighted_delta)}`, {
        description: deal.name,
        onUndo: undoMove(deal, back),
      });
      return r;
    } catch (e) {
      apply?.(deal.id, back);
      const code = errorCode(e);
      if (code === "lines_required") {
        try {
          const full = (await fetchCrmDeal(deal.id)).deal;
          setLining({ deal: full, stage, before: deal });
        } catch (e2) { toast.error(formatApiError(e2)); }
      } else {
        toast.error(formatApiError(e));
      }
      return null;
    }
  }, [apply, onSaved, undoMove]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = useCallback((deal, stage) => {
    if (!deal || !stage || stage === deal.stage) return;
    if (CLOSED.has(groupOf(stage))) { setClosing({ deal, outcome: groupOf(stage) === "won" ? "won" : "lost" }); return; }
    doMove(deal, stage);
  }, [doMove]); // eslint-disable-line react-hooks/exhaustive-deps

  const dialogs = (
    <>
      <CloseDialog
        open={!!closing}
        onOpenChange={(o) => !o && setClosing(null)}
        deal={closing?.deal}
        outcome={closing?.outcome}
        onConfirm={async ({ stage, reason, close_date }) => {
          await doMove(closing.deal, stage, { reason, close_date }); // a failure shows its own message (or the lines dialog)
        }}
      />
      <LinesDialog
        open={!!lining}
        onOpenChange={(o) => !o && setLining(null)}
        deal={lining?.deal}
        approvalPct={approvalPct}
        title="Add product values first"
        description={`Deals at ${label(lining?.stage)} need a product line with a value for each product. Add them and the deal moves.`}
        saveLabel={`Save and move to ${label(lining?.stage)}`}
        onSave={async (lines) => {
          const { deal: before, stage } = lining;
          const res = await patchCrmDeal(before.id, { lines, stage });
          const d = res.deal || {};
          onSaved?.({ ...before, ...d, line_count: (d.lines || []).length });
          const delta = (d.weighted_amount || 0) - (lining.before.weighted_amount || 0);
          undoToast(`Moved to ${d.stage_label || label(stage)} · weighted ${signedMoney(delta)}`, {
            description: `${before.name}: product lines saved`,
            onUndo: undoMove(lining.before, lining.before),
          });
        }}
      />
    </>
  );
  return { move, dialogs };
};
