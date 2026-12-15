// Who an account or lead has been assigned to, newest first (GET /admin/people/history/owners): changes made by hand,
// by territory routing and by hand-overs when someone leaves.
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { fetchOwnerHistory } from "@/lib/adminApi";
import { fmtDateTime } from "@/components/admin/kit";

const who = (name, email) => name || email || "unassigned";

export function OwnerHistory({ entity, id, refreshKey }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!id) return;
    fetchOwnerHistory({ entity, record_id: id, limit: 50 }).then(setRows).catch(() => setRows([]));
  }, [entity, id, refreshKey]);
  if (!rows) return null;
  return (
    <div data-testid={`owner-history-${entity}`}>
      <h4 className="mb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Owner history</h4>
      {rows.length ? (
        <ul className="divide-y divide-line/5">
          {rows.map((r) => (
            <li key={r.id} className="py-1.5 text-xs">
              <p className="flex flex-wrap items-center gap-1 text-foreground">
                {r.field === "bdr" && <span className="text-muted-foreground">BDR:</span>}
                <span className="text-muted-foreground">{who(r.from_name, r.from_email)}</span><ArrowRight className="h-3 w-3 text-muted-foreground" /><span>{who(r.to_name, r.to_email)}</span>
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{fmtDateTime(r.at)} · {r.reason} · {r.by}</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted-foreground">Same owner since it was first assigned.</p>}
    </div>
  );
}
