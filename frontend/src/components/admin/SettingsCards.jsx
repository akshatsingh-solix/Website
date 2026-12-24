import { useEffect, useState } from "react";
import { Check, CircleUser, Copy, Fingerprint, Gauge, KeyRound, Loader2, ShieldCheck, Smartphone, Trash2, UserPlus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TOKEN_KEY, changePassword, createResetLink, createUser, deletePasskey, dismissRecoveryRequest, fetchRecoveryRequests, fetchScoring, fetchSignInMethods, fetchUsers, formatApiError, newRecoveryCodes,
  passkeyRegisterOptions, passkeyRegisterVerify, resetUserTwoStep, saveScoring, totpDisable, totpEnable, totpSetup, updateUser,
} from "@/lib/adminApi";
import { createPasskey, passkeyCancelled, passkeysSupported } from "@/lib/passkey";
import { Badge, ROLE_LABELS, inputCls, productName, selectCls, useCan } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Avatar } from "@/components/admin/ui";
import { cn } from "@/lib/utils";

const Card = ({ icon: Icon, title, sub, children, testId }) => (
  <section className="rounded-2xl border border-line/10 bg-card p-6" data-testid={testId}>
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-line/[0.04] text-muted-foreground"><Icon className="h-5 w-5" strokeWidth={1.5} /></span>
      <div>
        <p className="font-display text-lg font-medium">{title}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
    <div className="mt-5">{children}</div>
  </section>
);

const EVENT_NAMES = {
  page_view: "Product page view", engaged: "45s+ reading a topic page", deep_scroll: "Read to 75%+", resource_view: "Opened a resource",
  resource_download: "Downloaded gated material", chat_topic: "Asked the concierge about it", cta_click: "Clicked demo/trial/contact", pricing_intent: "Asked about pricing", search: "Searched for it",
};

export function ScoringCard() {
  const can = useCan();
  const [s, setS] = useState(null);
  const [form, setForm] = useState({ mql_threshold: 45, half_life_days: 30 });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchScoring().then((d) => {
      setS(d);
      setForm({ mql_threshold: d.mql_threshold, half_life_days: d.half_life_days });
    }).catch((e) => toast.error(formatApiError(e)));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const d = await saveScoring({ mql_threshold: Number(form.mql_threshold), half_life_days: Number(form.half_life_days) });
      setS(d);
      toast.success(`Scoring saved · ${d.rescored} lead${d.rescored === 1 ? "" : "s"} rescored`);
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card icon={Gauge} title="Lead scoring & MQL rules" sub="How visitor intent becomes a product-tagged MQL" testId="scoring-card">
      {!s ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <label className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">MQL threshold
              <Input type="number" min={5} max={500} value={form.mql_threshold} onChange={(e) => setForm({ ...form, mql_threshold: e.target.value })} disabled={!can("manage")} className={cn(inputCls, "mt-1.5")} data-testid="scoring-threshold" />
              <span className="mt-1 block normal-case tracking-normal">Top product-line intent + fit must reach this.</span>
            </label>
            <label className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Interest half-life (days)
              <Input type="number" min={3} max={365} value={form.half_life_days} onChange={(e) => setForm({ ...form, half_life_days: e.target.value })} disabled={!can("manage")} className={cn(inputCls, "mt-1.5")} />
              <span className="mt-1 block normal-case tracking-normal">Old activity fades: half its points after this long.</span>
            </label>
            {can("manage") && <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Check />} Save & rescore leads</Button></div>}
          </form>
          <div className="mt-6 grid gap-6 text-xs sm:grid-cols-2">
            <div>
              <p className="mb-2 font-medium text-foreground">Behaviour points (per product)</p>
              <ul className="space-y-1 text-muted-foreground">
                {Object.entries(s.event_weights).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span>{EVENT_NAMES[k] || k}</span><span className="font-mono text-foreground">+{v}</span></li>)}
                {Object.entries(s.submission_weights).filter(([, v]) => v).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span>Form: {k}</span><span className="font-mono text-foreground">+{v}</span></li>)}
              </ul>
            </div>
            <div>
              <p className="mb-2 font-medium text-foreground">Fit points (max 40)</p>
              <ul className="space-y-1 text-muted-foreground">
                {Object.entries(s.fit).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span>{k.replace("_", " ")}</span><span className="text-right font-mono text-foreground">{v}</span></li>)}
              </ul>
              <p className="mb-2 mt-4 font-medium text-foreground">Always MQL (hand-raisers)</p>
              <p className="text-muted-foreground">{s.hand_raise.join(", ")} requests</p>
            </div>
          </div>
          <details className="mt-5 text-xs text-muted-foreground">
            <summary className="cursor-pointer text-foreground">Product lines and the products in each</summary>
            <ul className="mt-2 space-y-1.5">
              {s.lines.map((l) => <li key={l.key}><span className="text-foreground">{l.label}:</span> {l.products.map(productName).join(", ")}</li>)}
            </ul>
          </details>
        </>
      )}
    </Card>
  );
}

export function UsersCard() {
  const { user: me } = useAdmin();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ name: "", email: "", role: "viewer" });
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState(null);   // { email, password } or { email, link }: shown once
  const [requests, setRequests] = useState([]);

  const load = () => {
    fetchUsers().then(setUsers).catch((e) => toast.error(formatApiError(e)));
    fetchRecoveryRequests().then(setRequests).catch(() => setRequests([]));
  };
  // Same rule as the server (sign_in.reset_refusal): never yourself, never the owner, another admin only by the owner.
  const canReset = (u) => u.id !== me?.id && !u.owner && !u.disabled && (u.role !== "admin" || me?.owner);
  const link = async (u) => {
    try { const r = await createResetLink(u.id); setSecret({ email: r.email, link: r.link, minutes: r.minutes }); load(); } catch (err) { toast.error(formatApiError(err)); }
  };
  const tempPassword = (u) => window.confirm(`Give ${u.email} a new temporary password? Their current password stops working. They'll choose their own when they sign in.`)
    && patch(u, { reset_password: true }, "Temporary password created");
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await createUser(form);
      setSecret({ email: r.user.email, password: r.temporary_password });
      setForm({ name: "", email: "", role: "viewer" });
      load();
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setBusy(false);
    }
  };

  const patch = async (u, body, msg) => {
    try {
      const r = await updateUser(u.id, body);
      if (r.temporary_password) setSecret({ email: u.email, password: r.temporary_password });
      toast.success(msg);
      load();
    } catch (err) {
      toast.error(formatApiError(err));
    }
  };

  return (
    <Card icon={UsersRound} title="Team logins" sub="Who can open this admin, and what they can do" testId="users-card">
      {requests.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm" data-testid="recovery-requests">
          <p className="font-medium">Asked to get back in</p>
          <p className="mt-0.5 text-xs text-muted-foreground">First check it's really them: a call or a video, not just a chat message. Then give them a temporary password or a reset link yourself.</p>
          <ul className="mt-2 space-y-1.5">
            {requests.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{q.name} <span className="text-xs text-muted-foreground">{q.email} · {new Date(q.requested_at).toLocaleString()}{q.requests > 1 ? ` · asked ${q.requests} times` : ""}</span></span>
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => tempPassword(users.find((u) => u.id === q.user_id) || { id: q.user_id, email: q.email })}>Temporary password</Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => link({ id: q.user_id })}>Reset link</Button>
                  <Button size="sm" variant="ghost" className="h-8 text-xs" title="Not them, or already sorted" onClick={() => dismissRecoveryRequest(q.id).then(load)}>Dismiss</Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {secret && (
        <div className="mb-4 rounded-xl border border-teal/30 bg-teal/10 p-4 text-sm" data-testid="temp-password">
          {secret.password
            ? <p>Temporary password for <strong>{secret.email}</strong>. Give it to them yourself, privately (not in a group chat). It works once, for 72 hours: when they sign in, they choose their own. It won't be shown again.</p>
            : <p>Reset link for <strong>{secret.email}</strong>. Give it to them yourself, privately. It works once, for {secret.minutes} minutes. It won't be shown again.</p>}
          <div className="mt-2 flex items-center gap-2">
            <code className="max-w-full truncate rounded bg-background px-2 py-1 font-mono text-foreground">{secret.password || secret.link}</code>
            <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(secret.password || secret.link).then(() => toast.success("Copied"))}><Copy /> Copy</Button>
            <Button size="sm" variant="ghost" onClick={() => setSecret(null)}>Done</Button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-line/5">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm" data-testid="user-row">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={u.name} email={u.email} size={36} className={cn(u.disabled && "opacity-50")} />
              <div className="min-w-0">
                <p className={cn("flex flex-wrap items-center gap-x-2 font-medium", u.disabled && "text-muted-foreground")}>{u.name}
                  {u.owner && <Badge className="text-[var(--s1)]">Owner</Badge>}
                  {u.disabled && <Badge>No access</Badge>}
                  {u.must_change_password && <span title="They haven't chosen their own password yet"><Badge className="text-[var(--t-amber)]">Not signed in yet</Badge></span>}
                </p>
                <p className="truncate text-muted-foreground">{u.email}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={u.role} onChange={(e) => patch(u, { role: e.target.value }, "Role updated")} disabled={u.id === me?.id} className={cn(selectCls, "h-8 text-xs")} aria-label={`Role for ${u.email}`}>
                {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {u.id !== me?.id && (
                <>
                  {canReset(u) && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => tempPassword(u)}>Temporary password</Button>}
                  {canReset(u) && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => link(u)}>Reset link</Button>}
                  {canReset(u) && u.totp_enabled && (
                    <Button size="sm" variant="ghost" className="h-8 text-xs" title="For someone who lost their phone: switches their authenticator app off and signs them out"
                      onClick={async () => {
                        if (!window.confirm(`Switch off ${u.email}'s authenticator app? They'll sign in with their password only until they set it up again.`)) return;
                        try { await resetUserTwoStep(u.id); toast.success("Two-step sign-in reset"); } catch (err) { toast.error(formatApiError(err)); }
                      }}>Reset 2-step</Button>
                  )}
                  <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => patch(u, { disabled: !u.disabled }, u.disabled ? "Access restored" : "Access removed")}>{u.disabled ? "Enable" : "Disable"}</Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" required className={inputCls} data-testid="user-name" />
        <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Work email" required className={inputCls} data-testid="user-email" />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={selectCls} aria-label="Role" data-testid="user-role">
          {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Button type="submit" size="sm" className="h-10" disabled={busy} data-testid="user-add">{busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Add</Button>
      </form>
      <p className="mt-3 text-[11px] text-muted-foreground">Admin: everything but the owner console · Sales: all deals and leads, Radar, Outbound; a manager also runs Radar territories · Content editor: content, SEO, website, events · Leadership: works the CRM, reads Radar, Outbound and leads · Compliance: Outbound compliance, reads the rest of sales.</p>
    </Card>
  );
}

/** Who you're signed in as. Read only: an admin changes names and roles in Team. */
export function ProfileCard() {
  const { user } = useAdmin();
  const rows = [["Name", user?.name || "Not set"], ["Email", user?.email], ["Role", user?.owner ? "Owner" : ROLE_LABELS[user?.role] || user?.role]];
  return (
    <Card icon={CircleUser} title="Your profile" sub="To change your name or role, ask a MarkHub admin" testId="profile-card">
      <dl className="grid gap-3 text-sm sm:grid-cols-3">{rows.map(([k, v]) => (
        <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words font-medium">{v}</dd></div>
      ))}</dl>
    </Card>
  );
}

export function PasswordCard() {
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await changePassword(form);
      // Every other session ended; this one continues on the fresh token the server sent back.
      if (r?.data?.access_token) localStorage.setItem(TOKEN_KEY, r.data.access_token);
      setForm({ current_password: "", new_password: "" });
      toast.success("Password changed");
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card icon={KeyRound} title="Your password" sub="At least 10 characters with letters and numbers" testId="password-card">
      <form onSubmit={save} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Input type="password" autoComplete="current-password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} placeholder="Current password" required className={inputCls} />
        <Input type="password" autoComplete="new-password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} placeholder="New password" required className={inputCls} />
        <Button type="submit" size="sm" className="h-10" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Change</Button>
      </form>
    </Card>
  );
}

/** Passkeys and the authenticator app (sign_in.py on the server). */
export function SecurityCard() {
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState("");
  const [setup, setSetup] = useState(null);   // { qr, secret } while setting up the app
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState(null);   // recovery codes, shown once
  const [off, setOff] = useState(null);       // { password, code } while switching the app off
  const load = () => fetchSignInMethods().then(setM).catch(() => setM({ error: true }));
  useEffect(() => { load(); }, []);
  const act = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (err) { if (!passkeyCancelled(err)) toast.error(formatApiError(err)); } finally { setBusy(""); }
  };
  const addPasskey = () => act("passkey", async () => {
    const name = window.prompt("Name this passkey (for example: MacBook, iPhone)", "") ?? null;
    if (name === null) return;
    const { challenge_id, options } = await passkeyRegisterOptions();
    await passkeyRegisterVerify(challenge_id, await createPasskey(options), name || "Passkey");
    toast.success("Passkey added. Next time, choose \"Sign in with a passkey\".");
    load();
  });
  if (!m) return <Card icon={ShieldCheck} title="Sign-in & security" testId="security-card"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></Card>;
  if (m.error) return <Card icon={ShieldCheck} title="Sign-in & security" testId="security-card"><p className="text-xs text-muted-foreground">Not available on this server yet.</p></Card>;
  return (
    <Card icon={ShieldCheck} title="Sign-in & security" sub="Passkeys and an authenticator app protect your account if your password leaks" testId="security-card">
      <div className="space-y-6">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium"><Fingerprint className="h-4 w-4 text-teal" /> Passkeys</p>
          <p className="mt-1 text-xs text-muted-foreground">Sign in with Face ID, Touch ID, Windows Hello or your phone: no password to type or leak.</p>
          <ul className="mt-3 space-y-1.5">
            {m.passkeys.map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-lg border border-line/10 px-3 py-2 text-sm">
                <span>{p.name} <span className="text-xs text-muted-foreground">· added {p.created_at?.slice(0, 10)}{p.last_used_at ? ` · last used ${p.last_used_at.slice(0, 10)}` : ""}</span></span>
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${p.name}`} disabled={!!busy}
                  onClick={() => window.confirm(`Remove the passkey "${p.name}"?`) && act("del", async () => { await deletePasskey(p.id); load(); })}><Trash2 className="h-3.5 w-3.5" /></Button>
              </li>
            ))}
          </ul>
          {passkeysSupported()
            ? <Button size="sm" variant="outline" className="mt-3" onClick={addPasskey} disabled={!!busy} data-testid="passkey-add">{busy === "passkey" ? <Loader2 className="animate-spin" /> : <Fingerprint />} Add a passkey</Button>
            : <p className="mt-3 text-xs text-muted-foreground">This browser can't create passkeys.</p>}
        </div>

        <div>
          <p className="flex items-center gap-2 text-sm font-medium"><Smartphone className="h-4 w-4 text-teal" /> Authenticator app {m.totp_enabled && <span className="rounded-full bg-teal/15 px-2 py-0.5 text-[10px] uppercase tracking-wider text-teal">On</span>}</p>
          <p className="mt-1 text-xs text-muted-foreground">After your password, enter a 6-digit code from Google Authenticator, Microsoft Authenticator, 1Password or similar.</p>
          {codes && (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3" data-testid="recovery-codes">
              <p className="text-xs font-medium">Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They won't be shown again.</p>
              <pre className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</pre>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(codes.join("\n")); toast.success("Copied"); }}><Copy /> Copy</Button>
                <Button size="sm" onClick={() => setCodes(null)}>I've saved them</Button>
              </div>
            </div>
          )}
          {!m.totp_enabled && !setup && (
            <Button size="sm" variant="outline" className="mt-3" disabled={!!busy} data-testid="totp-start" onClick={() => act("setup", async () => { setSetup(await totpSetup()); setCode(""); })}>
              {busy === "setup" ? <Loader2 className="animate-spin" /> : <Smartphone />} Set up an authenticator app
            </Button>
          )}
          {setup && (
            <div className="mt-3 space-y-3" data-testid="totp-setup">
              <p className="text-xs">1. In your authenticator app, add an account and scan this code.</p>
              <img src={setup.qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-lg bg-white p-1" />
              <p className="text-xs text-muted-foreground">Can't scan? Enter this key: <span className="select-all break-all font-mono">{setup.secret}</span></p>
              <p className="text-xs">2. Enter the 6-digit code it shows.</p>
              <div className="flex gap-2">
                <Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" className={cn(inputCls, "w-36 font-mono")} data-testid="totp-code" />
                <Button size="sm" className="h-10" disabled={!!busy || code.trim().length < 6} data-testid="totp-enable"
                  onClick={() => act("enable", async () => { const r = await totpEnable(code.trim()); setCodes(r.recovery_codes); setSetup(null); load(); toast.success("Authenticator app is on"); })}>
                  {busy === "enable" ? <Loader2 className="animate-spin" /> : <Check />} Turn on
                </Button>
                <Button size="sm" variant="ghost" className="h-10" onClick={() => setSetup(null)}>Cancel</Button>
              </div>
            </div>
          )}
          {m.totp_enabled && !off && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{m.recovery_codes_left} recovery codes left.</span>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => {
                const c = window.prompt("Enter a current code from your authenticator app to get new recovery codes");
                if (c) act("codes", async () => { setCodes((await newRecoveryCodes(c)).recovery_codes); load(); });
              }}>New recovery codes</Button>
              <Button size="sm" variant="ghost" onClick={() => setOff({ password: "", code: "" })}>Turn off</Button>
            </div>
          )}
          {off && (
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]" data-testid="totp-off">
              <Input type="password" autoComplete="current-password" placeholder="Your password" value={off.password} onChange={(e) => setOff({ ...off, password: e.target.value })} className={inputCls} />
              <Input inputMode="numeric" placeholder="Code from the app" value={off.code} onChange={(e) => setOff({ ...off, code: e.target.value })} className={inputCls} />
              <Button size="sm" variant="destructive" className="h-10" disabled={!!busy || !off.password || off.code.length < 6}
                onClick={() => act("off", async () => { await totpDisable(off.password, off.code); setOff(null); load(); toast.success("Authenticator app turned off"); })}>Turn off</Button>
              <Button size="sm" variant="ghost" className="h-10" onClick={() => setOff(null)}>Cancel</Button>
            </div>
          )}
        </div>

        {m.events?.length > 0 && (
          <div>
            <p className="text-sm font-medium">Recent sign-in changes</p>
            <p className="mt-1 text-xs text-muted-foreground">If you don't recognise one, tell your MarkHub admin straight away.</p>
            <ul className="mt-2 space-y-1 text-xs" data-testid="security-events">
              {m.events.map((e, i) => (
                <li key={i} className="flex justify-between gap-3"><span>{EVENT_TEXT[e.event] || e.event}{e.by ? ` · by ${e.by}` : ""}</span><span className="shrink-0 font-mono text-muted-foreground">{new Date(e.at).toLocaleString()}</span></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

const EVENT_TEXT = {
  password_changed: "Password changed", password_reset: "Password reset with a link", password_set_from_temporary: "Own password chosen",
  temporary_password_set: "Temporary password created", reset_link_created: "Reset link created", reset_email_sent: "Reset email sent",
  recovery_requested: "Asked to get back in", recovery_dismissed: "Request to get back in dismissed", two_step_on: "Authenticator app turned on",
  two_step_off: "Authenticator app turned off", two_step_reset: "Authenticator app reset", passkey_added: "Passkey added", passkey_removed: "Passkey removed",
};
