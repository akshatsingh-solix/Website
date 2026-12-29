import axios from "axios";
import { API } from "./api";
import { makeResilient } from "./net";
import { getInternalView, setMarkedInternal } from "./internalTraffic";

export const TOKEN_KEY = "solix_admin_token";

export const adminApi = axios.create({ baseURL: API, timeout: 30000 });

adminApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

adminApi.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && !err.config?.url?.includes("/auth/login")) {
      localStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new CustomEvent("solix:admin-logout"));
    }
    return Promise.reject(err);
  }
);
// "Confirm it's you" (the server's two_step.py): a risky button answers 403 confirm_required. A dialog mounted by
// the layout (ConfirmItsYou) asks for a passkey or code and hands back a token, kept for its few minutes, and the
// request runs again with it. Two-step being compulsory and not set up answers 403 two_step_setup.
const CONFIRM_HEADER = "X-MarkHub-Confirm";
let confirmAsk = null;
let confirmSaved = { token: "", until: 0 };
export const setConfirmAsk = (fn) => { confirmAsk = fn; };
adminApi.interceptors.request.use((config) => {
  if (confirmSaved.token && Date.now() < confirmSaved.until) config.headers[CONFIRM_HEADER] = confirmSaved.token;
  return config;
});
adminApi.interceptors.response.use((r) => r, async (err) => {
  const code = err.response?.status === 403 && err.response?.data?.detail?.code;
  if (code === "two_step_setup") window.dispatchEvent(new CustomEvent("solix:two-step-setup"));
  if (code === "confirm_required" && confirmAsk && !err.config?._confirmed) {
    const got = await confirmAsk();
    if (got?.confirm_token) {
      confirmSaved = { token: got.confirm_token, until: Date.now() + (got.minutes || 5) * 60000 - 15000 };
      err.config._confirmed = true;
      err.config.headers[CONFIRM_HEADER] = got.confirm_token;
      return adminApi(err.config);
    }
    // Closed without confirming: say so, rather than repeat the server's "Confirm it's you" as if the button were broken.
    err.response.data.detail.message = "Not confirmed, so nothing was changed. Press the button again, then use your passkey or code in the box that opens.";
  }
  return Promise.reject(err);
});
window.addEventListener("solix:admin-logout", () => { confirmSaved = { token: "", until: 0 }; });

// Admin writes retry through a restart too: every write carries an Idempotency-Key, so a retry never repeats it.
makeResilient(adminApi, { retryWrites: true });

// Short-lived cache for admin reads, so moving between admin pages (or
// reopening a lead) is instant on a slow link, and identical requests in
// flight share one round trip. Any write clears it, so a page never shows
// data older than your own last change. Pass { fresh: true } to bypass it
// (polling), and file downloads are never cached.
const GET_TTL_MS = 20000;
const getCache = new Map();
export const clearAdminCache = () => getCache.clear();
const rawGet = adminApi.get.bind(adminApi);
adminApi.get = (url, config = {}) => {
  const { fresh, ...rest } = config;
  // Every admin read follows the internal-traffic switch in the header (hide / include / only Solix's own people).
  // It is a query parameter, not a header, so each view is its own URL for every cache along the way.
  if (url.startsWith("/admin/") && !(rest.params && "internal" in rest.params)) rest.params = { ...(rest.params || {}), internal: getInternalView() };
  if (rest.responseType) return rawGet(url, rest);
  const key = url + "?" + JSON.stringify(rest.params || {});
  const hit = getCache.get(key);
  if (!fresh && hit && (hit.pending || Date.now() - hit.at < GET_TTL_MS)) return hit.promise;
  const entry = { pending: true, at: 0 };
  entry.promise = rawGet(url, rest).then(
    (r) => { entry.pending = false; entry.at = Date.now(); return r; },
    (err) => { if (getCache.get(key) === entry) getCache.delete(key); throw err; },
  );
  getCache.set(key, entry);
  return entry.promise;
};
adminApi.interceptors.request.use((config) => {
  if (!["get", "head", "options"].includes((config.method || "get").toLowerCase())) clearAdminCache();
  return config;
});
adminApi.interceptors.response.use(
  (r) => {
    if (!["get", "head", "options"].includes((r.config?.method || "get").toLowerCase())) clearAdminCache();
    return r;
  },
  (err) => {
    if (!["get", "head", "options"].includes((err.config?.method || "get").toLowerCase())) clearAdminCache();
    return Promise.reject(err);
  },
);
window.addEventListener("solix:admin-logout", clearAdminCache);

export const formatApiError = (err) => {
  if (err && !err.response && err.code !== "ERR_CANCELED") {
    // No answer at all, even after retrying for about a minute and a half: say what that means, not "Network Error".
    return typeof navigator !== "undefined" && navigator.onLine === false
      ? "You're offline. Check your connection and try again."
      : "Can't reach the MarkHub server right now. It may be restarting; we kept trying for over a minute. Please try again in a moment.";
  }
  const detail = err?.response?.data?.detail;
  if (!detail) return err?.message || "Something went wrong.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((e) => e?.msg ?? JSON.stringify(e)).join(" ");
  // Structured errors ({code, message}, e.g. the CRM's lines_required) carry their own plain message.
  return detail?.message ?? detail?.msg ?? String(detail);
};

export const adminLogin = (email, password) => adminApi.post("/auth/login", { email, password }, { secret: true }).then((r) => r.data);
export const adminMe = () => adminApi.get("/auth/me", { fresh: true }).then((r) => r.data);
// Sign-in beyond the password (sign_in.py): reset links, the authenticator app, passkeys.
export const adminLoginSecondStep = (mfa_token, code) => adminApi.post("/auth/login/2fa", { mfa_token, code }, { secret: true }).then((r) => r.data);
export const requestPasswordReset = (email) => adminApi.post("/auth/forgot-password", { email }).then((r) => r.data);
export const resetPassword = (token, password) => adminApi.post("/auth/reset-password", { token, password }, { secret: true }).then((r) => r.data);
export const passkeyLoginOptions = () => adminApi.post("/auth/passkeys/login/options").then((r) => r.data);
export const passkeyLoginVerify = (challenge_id, credential) => adminApi.post("/auth/passkeys/login/verify", { challenge_id, credential }, { secret: true }).then((r) => r.data);
export const passkeyRegisterOptions = () => adminApi.post("/auth/passkeys/register/options").then((r) => r.data);
export const passkeyRegisterVerify = (challenge_id, credential, name) => adminApi.post("/auth/passkeys/register/verify", { challenge_id, credential, name }).then((r) => r.data);
export const confirmPasskeyOptions = () => adminApi.post("/auth/confirm/passkey/options").then((r) => r.data);
export const confirmItsYou = (body) => adminApi.post("/auth/confirm", body, { secret: true }).then((r) => r.data);
export const fetchTwoStepPolicy = () => adminApi.get("/admin/core/two-step", { fresh: true }).then((r) => r.data);
export const saveTwoStepPolicy = (group, on) => adminApi.put("/admin/core/two-step", { group, on }).then((r) => r.data);
export const fetchSignInMethods = () => adminApi.get("/auth/passkeys", { fresh: true }).then((r) => r.data);
export const deletePasskey = (id) => adminApi.delete(`/auth/passkeys/${id}`);
export const totpSetup = () => adminApi.post("/auth/2fa/totp/setup").then((r) => r.data);
export const totpEnable = (code) => adminApi.post("/auth/2fa/totp/enable", { code }).then((r) => r.data);
export const totpDisable = (password, code) => adminApi.post("/auth/2fa/totp/disable", { password, code }, { secret: true }).then((r) => r.data);
export const newRecoveryCodes = (code) => adminApi.post("/auth/2fa/recovery-codes", { code }).then((r) => r.data);
export const resetUserTwoStep = (userId) => adminApi.post(`/auth/2fa/reset/${userId}`).then((r) => r.data);
export const fetchCaptcha = () => adminApi.get("/auth/captcha", { fresh: true }).then((r) => r.data);
export const loginNewPassword = (body) => adminApi.post("/auth/login/new-password", body, { secret: true }).then((r) => r.data);
export const fetchRecoveryRequests = () => adminApi.get("/admin/users/recovery", { fresh: true }).then((r) => r.data);
export const createResetLink = (userId) => adminApi.post(`/admin/users/${userId}/reset-link`).then((r) => r.data);
export const dismissRecoveryRequest = (id) => adminApi.delete(`/admin/users/recovery/${id}`);
export const fetchStats = (opts = {}) => adminApi.get("/admin/stats", opts).then((r) => r.data);
export const fetchLeads = (params, opts = {}) => adminApi.get("/admin/submissions", { params, ...opts }).then((r) => r.data);
export const deleteLead = (id) => adminApi.delete(`/admin/submissions/${id}`);
export const updateLead = (id, body) => adminApi.patch(`/admin/submissions/${id}`, body).then((r) => r.data);
export const fetchTeam = () => adminApi.get("/admin/team").then((r) => r.data);
export const saveTeam = (members) => adminApi.put("/admin/team", { members }).then((r) => r.data);
// Sales people: add, edit, hand over (a leaver's accounts, leads, BDR links and territory move to someone), remove,
// and the history of who owned each account and lead.
export const fetchSalesPeople = () => adminApi.get("/admin/people", { fresh: true }).then((r) => r.data);
export const addPerson = (body) => adminApi.post("/admin/people", body).then((r) => r.data);
export const editPerson = (email, body) => adminApi.patch(`/admin/people/${encodeURIComponent(email)}`, body).then((r) => r.data);
export const handOverPerson = (email, body) => adminApi.post(`/admin/people/${encodeURIComponent(email)}/handover`, body).then((r) => r.data);
export const removePerson = (email) => adminApi.delete(`/admin/people/${encodeURIComponent(email)}`).then((r) => r.data);
export const fetchOwnerHistory = (params) => adminApi.get("/admin/people/history/owners", { params, fresh: true }).then((r) => r.data);
export const fetchSettings = () => adminApi.get("/admin/settings").then((r) => r.data);
export const saveSettings = (body) => adminApi.put("/admin/settings", body).then((r) => r.data);
export const fetchNotifications = () => adminApi.get("/admin/notifications", { fresh: true }).then((r) => r.data);
export const fetchChats = (params, opts = {}) => adminApi.get("/admin/chats", { params, ...opts }).then((r) => r.data);
export const fetchChat = (sessionId) => adminApi.get(`/admin/chats/${sessionId}`).then((r) => r.data);
export const fetchSolStatus = () => adminApi.get("/chat/status").then((r) => r.data);
export const setChatInternal = (sessionId, internal) => adminApi.post(`/admin/chats/${sessionId}/internal`, { internal }).then((r) => r.data);
export const setSubmissionInternal = (id, internal) => adminApi.post(`/admin/submissions/${id}/internal`, { internal }).then((r) => r.data);

// --- Internal traffic (Settings > Internal traffic) ---
export const fetchInternal = () => adminApi.get("/admin/internal", { fresh: true }).then((r) => r.data);
export const saveInternal = (body) => adminApi.put("/admin/internal", body).then((r) => r.data);
export const rescanInternal = () => adminApi.post("/admin/internal/rescan", null, { timeout: 120000 }).then((r) => r.data);
/** Mark the browser MarkHub runs in as internal, so its visits to the site are the team's, not a prospect's. */
export const markThisBrowser = async ({ internal = true, explicit = false } = {}) => {
  let visitorId = null;
  try { visitorId = localStorage.getItem("solix_vid"); } catch { /* storage blocked */ }
  const r = await adminApi.post("/admin/internal/this-browser", { visitor_id: visitorId || null, internal, explicit });
  if (r.data.internal) setMarkedInternal(true);
  else if (explicit && !internal) setMarkedInternal(false);
  return r.data;
};
// --- Sol control (Admin > Conversations): routing, knowledge, learning, quality ---
export const fetchSolConfig = (opts = {}) => adminApi.get("/admin/sol/config", opts).then((r) => r.data);
export const saveSolConfig = (body) => adminApi.put("/admin/sol/config", body).then((r) => r.data);
export const testSolProvider = (body) => adminApi.post("/admin/sol/test", body, { timeout: 60000 }).then((r) => r.data);
export const reindexSol = () => adminApi.post("/admin/sol/reindex").then((r) => r.data);
export const clearSolCache = () => adminApi.post("/admin/sol/cache/clear").then((r) => r.data);
export const fetchSolGaps = (status = "open") => adminApi.get("/admin/sol/gaps", { params: { status } }).then((r) => r.data);
export const learnSolGap = (id, body) => adminApi.post(`/admin/sol/gaps/${id}/learn`, body).then((r) => r.data);
export const dismissSolGap = (id) => adminApi.post(`/admin/sol/gaps/${id}/dismiss`).then((r) => r.data);
export const fetchSolLearned = () => adminApi.get("/admin/sol/learned").then((r) => r.data);
export const addSolLearned = (body) => adminApi.post("/admin/sol/learned", body).then((r) => r.data);
export const patchSolLearned = (id, body) => adminApi.patch(`/admin/sol/learned/${id}`, body).then((r) => r.data);
export const deleteSolLearned = (id) => adminApi.delete(`/admin/sol/learned/${id}`);
export const researchSol = (body) => adminApi.post("/admin/sol/research", body, { timeout: 90000 }).then((r) => r.data);
export const fetchSolInsights = (days = 7) => adminApi.get("/admin/sol/insights", { params: { days } }).then((r) => r.data);
export const fetchSolProfile = (sessionId) => adminApi.get(`/admin/sol/profile/${sessionId}`).then((r) => r.data);

// --- Leads, reports, views, scoring, users ---------------------------------
const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== "all"));
export const fetchPeople = (params, opts = {}) => adminApi.get("/admin/leads", { params: clean(params), ...opts }).then((r) => r.data);
/** How many leads sit at each score, under the same filters (the picture on the Leads page). */
export const fetchLeadScores = (params, opts = {}) => adminApi.get("/admin/leads/scores", { params: clean(params), ...opts }).then((r) => r.data);
// An older server has no /content/tags: fall back to the Leads list, which editors may be refused.
export const fetchContentTags = () => adminApi.get("/admin/content/tags").then((r) => r.data).catch(() => adminApi.get("/admin/leads/meta").then((r) => r.data));
export const fetchLeadsMeta = () => adminApi.get("/admin/leads/meta").then((r) => r.data);
export const fetchLead = (id) => adminApi.get(`/admin/leads/${id}`).then((r) => r.data);
/** The CRM account and contact a deal made from this lead starts with (or what to create them with). Writes nothing. */
export const fetchLeadDealPrefill = (id) => adminApi.get(`/admin/leads/${id}/deal-prefill`, { fresh: true }).then((r) => r.data);
/** The lead behind a form: { lead: {id, stage, owner, product} | null }. */
export const fetchSubmissionLead = (id) => adminApi.get(`/admin/submissions/${id}/lead`, { fresh: true }).then((r) => r.data.lead);
export const patchLead = (id, body) => adminApi.patch(`/admin/leads/${id}`, body).then((r) => r.data);
export const bulkPatchLeads = (body) => adminApi.post("/admin/leads/bulk", body).then((r) => r.data);
export const rescoreLead = (id) => adminApi.post(`/admin/leads/${id}/rescore`).then((r) => r.data);
export const setLeadInternal = (id, internal) => adminApi.post(`/admin/leads/${id}/internal`, { internal }).then((r) => r.data);
export const fetchOverview = (params, opts = {}) => adminApi.get("/admin/reports/overview", { params: clean(params), ...opts }).then((r) => r.data);
// Per website (www.solix.com, the prototype, sandbox copies): is MarkHub receiving its visitor journeys and forms.
export const fetchTrackingSites = () => adminApi.get("/admin/tracking/sites").then((r) => r.data);
export const fetchViews = () => adminApi.get("/admin/views").then((r) => r.data);
export const createView = (body) => adminApi.post("/admin/views", body).then((r) => r.data);
export const deleteView = (id) => adminApi.delete(`/admin/views/${id}`);
export const fetchScoring = () => adminApi.get("/admin/scoring").then((r) => r.data);
export const saveScoring = (body) => adminApi.put("/admin/scoring", body).then((r) => r.data);
export const fetchUsers = () => adminApi.get("/admin/users").then((r) => r.data);
export const createUser = (body) => adminApi.post("/admin/users", body, { secret: true }).then((r) => r.data);
export const updateUser = (id, body) => adminApi.patch(`/admin/users/${id}`, body, { secret: !!body?.reset_password }).then((r) => r.data);
export const changePassword = (body) => adminApi.post("/auth/password", body);

// --- Content (CMS) ----------------------------------------------------------
export const fetchContentList = (params) => adminApi.get("/admin/content", { params: clean(params) }).then((r) => r.data);
export const fetchContentItem = (id) => adminApi.get(`/admin/content/${id}`).then((r) => r.data);
export const createContent = (body) => adminApi.post("/admin/content", body).then((r) => r.data);
export const updateContent = (id, body) => adminApi.put(`/admin/content/${id}`, body).then((r) => r.data);
export const publishContent = (id, publish_at) => adminApi.post(`/admin/content/${id}/publish`, { publish_at: publish_at || null }).then((r) => r.data);
export const unpublishContent = (id) => adminApi.post(`/admin/content/${id}/unpublish`).then((r) => r.data);
export const archiveContent = (id) => adminApi.delete(`/admin/content/${id}`);
export const fetchContentVersions = (id) => adminApi.get(`/admin/content/${id}/versions`).then((r) => r.data);
export const restoreContentVersion = (id, v) => adminApi.post(`/admin/content/${id}/versions/${v}/restore`).then((r) => r.data);
export const uploadFile = (file) => {
  const form = new FormData();
  form.append("file", file);
  return adminApi.post("/admin/files", form, { timeout: 120000 }).then((r) => r.data);
};
export const fetchFiles = (params) => adminApi.get("/admin/files", { params }).then((r) => r.data);
/** Absolute URL for a backend file path like /api/files/<id>/<name>. */
export const apiFileUrl = (path) => (path && path.startsWith("/api/") ? `${API}${path.slice(4)}` : path);

async function saveBlob(res, fallback) {
  const name = /filename="?([^"]+)"?/.exec(res.headers["content-disposition"] || "")?.[1] || fallback;
  const url = URL.createObjectURL(res.data);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportPeople(params, format) {
  const res = await adminApi.get("/admin/leads-export", { params: { ...clean(params), format }, responseType: "blob", timeout: 120000 });
  await saveBlob(res, `solix-leads.${format}`);
}

export async function downloadLeadsCsv(params) {
  const res = await adminApi.get("/admin/submissions/export", { params, responseType: "blob" });
  const name = /filename="?([^"]+)"?/.exec(res.headers["content-disposition"] || "")?.[1] || "solix-leads.csv";
  const url = URL.createObjectURL(res.data);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Events (SOLIXEmpower registrations) -------------------------------------
export const fetchEvents = () => adminApi.get("/admin/events").then((r) => r.data);
export const fetchEventSettings = (slug, opts = {}) => adminApi.get(`/admin/events/${slug}`, opts).then((r) => r.data);
export const saveEventSettings = (slug, body) => adminApi.put(`/admin/events/${slug}`, body).then((r) => r.data);
export const fetchRegistrations = (slug, params) => adminApi.get(`/admin/events/${slug}/registrations`, { params: clean(params) }).then((r) => r.data);
export const patchRegistration = (slug, id, body) => adminApi.patch(`/admin/events/${slug}/registrations/${id}`, body).then((r) => r.data);
export async function exportRegistrations(slug, params, format) {
  const res = await adminApi.get(`/admin/events/${slug}/registrations-export`, { params: { ...clean(params), format }, responseType: "blob", timeout: 120000 });
  await saveBlob(res, `${slug}-registrations.${format}`);
}

// --- Built-in content, website migration, site settings, asset emails -------
export const importBuiltin = (items, on_conflict = "skip") => adminApi.post("/admin/content/import-builtin", { items, on_conflict }, { timeout: 120000 }).then((r) => r.data);
export const previewMigration = (body) => adminApi.post("/admin/migrations/preview", body, { timeout: 180000 }).then((r) => r.data);
export const startMigration = (body) => adminApi.post("/admin/migrations", body, { timeout: 60000 }).then((r) => r.data);
export const fetchMigrations = () => adminApi.get("/admin/migrations", { fresh: true }).then((r) => r.data);
export const fetchMigration = (id) => adminApi.get(`/admin/migrations/${id}`, { fresh: true }).then((r) => r.data);
export const cancelMigration = (id) => adminApi.post(`/admin/migrations/${id}/cancel`).then((r) => r.data);
export async function downloadRedirects(format) {
  const res = await adminApi.get("/admin/migrations/redirects", { params: { format }, responseType: "blob" });
  await saveBlob(res, `redirects.${format === "nginx" ? "nginx.conf" : format === "apache" ? "htaccess" : "csv"}`);
}
export const fetchSite = () => adminApi.get("/admin/site").then((r) => r.data);
export const saveSite = (body) => adminApi.put("/admin/site", body).then((r) => r.data);
export const fetchDelivery = () => adminApi.get("/admin/delivery").then((r) => r.data);
export const saveDelivery = (body) => adminApi.put("/admin/delivery", body).then((r) => r.data);
export const fetchDeliveries = (params) => adminApi.get("/admin/deliveries", { params: clean(params) }).then((r) => r.data);
export const testDelivery = (body) => adminApi.post("/admin/deliveries/test", body, { timeout: 60000 }).then((r) => r.data);
export const resendDelivery = (id) => adminApi.post(`/admin/deliveries/${id}/resend`, null, { timeout: 60000 }).then((r) => r.data);
export const publishImported = () => adminApi.post("/admin/content-imported/publish").then((r) => r.data);
export const restoreImportedDates = () => adminApi.post("/admin/content-imported/restore-dates").then((r) => r.data);

// --- SEO / AEO / GEO analytics ------------------------------------------------
export const fetchSeoStatus = () => adminApi.get("/admin/seo/status", { fresh: true }).then((r) => r.data);
export const fetchSeoConfig = () => adminApi.get("/admin/seo/config").then((r) => r.data);
export const saveSeoConfig = (body) => adminApi.put("/admin/seo/config", body).then((r) => r.data);
export const fetchSeoSnapshot = (geo) => adminApi.get("/admin/seo/snapshot", { params: { geo } }).then((r) => r.data);
export const syncSeo = (geo) => adminApi.post("/admin/seo/sync", { geo }, { timeout: 300000 }).then((r) => r.data);
export const discoverCompetitors = (geo) => adminApi.post("/admin/seo/competitors/discover", { geo }, { timeout: 60000 }).then((r) => r.data);
export const fetchSeoUrl = (url, geo) => adminApi.get("/admin/seo/url", { params: { url, geo }, timeout: 60000 }).then((r) => r.data);
export const fetchSeoKeyword = (phrase, geo) => adminApi.get("/admin/seo/keyword", { params: { phrase, geo }, timeout: 60000 }).then((r) => r.data);
export const fetchSeoTopics = (refresh) => adminApi.get("/admin/seo/topics", { params: refresh ? { refresh: true } : {}, timeout: 120000, fresh: !!refresh }).then((r) => r.data);
export const fetchDeepDive = (topic, refresh) => adminApi.post("/admin/seo/topics/deep-dive", { topic, refresh: !!refresh }, { timeout: 300000 }).then((r) => r.data);
export const fetchAiVisibility = () => adminApi.get("/admin/seo/ai-visibility").then((r) => r.data);
export const runAiVisibility = () => adminApi.post("/admin/seo/ai-visibility/run", null, { timeout: 600000 }).then((r) => r.data);

// --- Radar (competitive-intent accounts) ----------------------------------------
export const fetchRadarMeta = () => adminApi.get("/admin/radar/meta").then((r) => r.data);
export const fetchRadarSummary = (params, opts = {}) => adminApi.get("/admin/radar/summary", { params: clean(params), ...opts }).then((r) => r.data);
export const fetchRadarAccounts = (params, opts = {}) => adminApi.get("/admin/radar/accounts", { params: clean(params), ...opts }).then((r) => r.data);
export const fetchRadarReps = (days = 30) => adminApi.get("/admin/radar/reps", { params: { days }, fresh: true }).then((r) => r.data);
// Live web research and Hunter: takes a few seconds, so a longer timeout.
export const findRadarPeople = (id) => adminApi.post(`/admin/radar/accounts/${id}/people`, null, { timeout: 120000 }).then((r) => r.data);
export const fetchRadarAccount = (id, opts = {}) => adminApi.get(`/admin/radar/accounts/${id}`, opts).then((r) => r.data);
export const decideRadarCrmMatch = (id, crm_company_id, same) => adminApi.post(`/admin/radar/accounts/${id}/crm-match`, { crm_company_id, same }).then((r) => r.data);
export const patchRadarAccount = (id, body) => adminApi.patch(`/admin/radar/accounts/${id}`, body).then((r) => r.data);
export const createRadarAccount = (body) => adminApi.post("/admin/radar/accounts", body).then((r) => r.data);
export const addRadarSignal = (id, body) => adminApi.post(`/admin/radar/accounts/${id}/signals`, body).then((r) => r.data);
export const deleteRadarSignal = (id) => adminApi.delete(`/admin/radar/signals/${id}`);
export const markRadarSeen = (body) => adminApi.post("/admin/radar/seen", body).then((r) => r.data);
export const requestResearch = (id) => adminApi.post(`/admin/radar/accounts/${id}/research`).then((r) => r.data);
export const voteRadarTheory = (id, theory, vote) => adminApi.post(`/admin/radar/accounts/${id}/theories/${theory}/vote`, { vote }).then((r) => r.data);
export const investigateRadarAccount = (id) => adminApi.post(`/admin/radar/accounts/${id}/investigate`).then((r) => r.data);
export const fetchResearchQueue = (status = "draft") => adminApi.get("/admin/radar/research", { params: { status, limit: 1000 }, fresh: true }).then((r) => r.data);
export const reviewResearch = (id, body) => adminApi.patch(`/admin/radar/research/${id}`, body).then((r) => r.data);
export const promoteToLead = (id, body) => adminApi.post(`/admin/radar/accounts/${id}/promote`, body).then((r) => r.data);
export const fetchTerritories = () => adminApi.get("/admin/radar/territories").then((r) => r.data);
export const fetchTerritoryAtlas = () => adminApi.get("/admin/radar/atlas", { fresh: true }).then((r) => r.data);
export const saveTerritories = (body) => adminApi.put("/admin/radar/territories", body).then((r) => r.data);
export const previewRouting = (params) => adminApi.get("/admin/radar/routing/preview", { params: clean(params) }).then((r) => r.data);
export const fetchRadarConfig = () => adminApi.get("/admin/radar/config").then((r) => r.data);
export const saveRadarConfig = (body) => adminApi.put("/admin/radar/config", body).then((r) => r.data);
export const runRadar = (steps) => adminApi.post("/admin/radar/run", { steps }).then((r) => r.data);
export const fetchRadarProviders = () => adminApi.get("/admin/radar/providers", { fresh: true }).then((r) => r.data);
export const saveRadarProviders = (body) => adminApi.put("/admin/radar/providers", body).then((r) => r.data);
export const testRadarProvider = (name) => adminApi.post(`/admin/radar/providers/${encodeURIComponent(name)}/test`, null, { timeout: 90000 }).then((r) => r.data);
export const importRadarIntent = (csv, source) => adminApi.post("/admin/radar/intent/import", { csv, source }, { timeout: 300000 }).then((r) => r.data);
export const recheckRadarSizes = () => adminApi.post("/admin/radar/size/recheck").then((r) => r.data);
export const enrichRadarAccount = (id) => adminApi.post(`/admin/radar/accounts/${id}/enrich`, null, { timeout: 120000 }).then((r) => r.data);
export const fetchLegacyRadar = (owner) => adminApi.get("/admin/radar/legacy.json", { params: clean({ owner }) }).then((r) => r.data);
export const importRadar = (file) => {
  const form = new FormData();
  form.append("file", file);
  return adminApi.post("/admin/radar/import", form, { timeout: 300000 }).then((r) => r.data);
};
export async function exportRadarWorkbook(owner) {
  const res = await adminApi.get("/admin/radar/export.xlsx", { params: clean({ owner }), responseType: "blob", timeout: 120000 });
  await saveBlob(res, "Competitive_Intent_Radar.xlsx");
}

// --- EchoLocate outbound ------------------------------------------------------------
export const fetchOutboundKpis = (days = 30, opts = {}) => adminApi.get("/admin/outbound/kpis", { params: { days }, ...opts }).then((r) => r.data);
export const fetchContacts = (params, opts = {}) => adminApi.get("/admin/outbound/contacts", { params: clean(params), ...opts }).then((r) => r.data);
export const createContact = (body) => adminApi.post("/admin/outbound/contacts", body).then((r) => r.data);
export const patchContact = (id, body) => adminApi.patch(`/admin/outbound/contacts/${id}`, body).then((r) => r.data);
export const deleteContact = (id) => adminApi.delete(`/admin/outbound/contacts/${id}`);
export const verifyContact = (id) => adminApi.post(`/admin/outbound/contacts/${id}/verify`, null, { timeout: 90000 }).then((r) => r.data);
export const findContactEmail = (id) => adminApi.post(`/admin/outbound/contacts/${id}/find-email`, null, { timeout: 180000 }).then((r) => r.data);
export const importContacts = (csv) => adminApi.post("/admin/outbound/contacts/import", { csv }, { timeout: 180000 }).then((r) => r.data);
export const fetchGate = (contactId) => adminApi.get(`/admin/compliance/gate/${contactId}`, { fresh: true }).then((r) => r.data);
// How the team's first messages should sound (guidance plus examples without names).
export const fetchOpenerStyle = () => adminApi.get("/admin/outbound/style").then((r) => r.data);
export const saveOpenerStyle = (guidance) => adminApi.put("/admin/outbound/style", { guidance }).then((r) => r.data);
export const addOpenerExample = (body) => adminApi.post("/admin/outbound/style/examples", body).then((r) => r.data);
export const deleteOpenerExample = (id) => adminApi.delete(`/admin/outbound/style/examples/${id}`);
export const fetchSequences = () => adminApi.get("/admin/outbound/sequences").then((r) => r.data);
export const createSequence = (body) => adminApi.post("/admin/outbound/sequences", body).then((r) => r.data);
export const updateSequence = (id, body) => adminApi.put(`/admin/outbound/sequences/${id}`, body).then((r) => r.data);
export const enrollContacts = (body) => adminApi.post("/admin/outbound/enrollments", body, { timeout: 120000 }).then((r) => r.data);
export const fetchEnrollments = (params, opts = {}) => adminApi.get("/admin/outbound/enrollments", { params: clean(params), ...opts }).then((r) => r.data);
export const patchEnrollment = (id, body) => adminApi.patch(`/admin/outbound/enrollments/${id}`, body).then((r) => r.data);
export const logReply = (body) => adminApi.post("/admin/outbound/replies", body, { timeout: 60000 }).then((r) => r.data);
export const fetchReplies = (params, opts = {}) => adminApi.get("/admin/outbound/replies", { params: clean(params), ...opts }).then((r) => r.data);
export const fetchSends = (params) => adminApi.get("/admin/outbound/sends", { params: clean(params) }).then((r) => r.data);
export const runOutboundTick = () => adminApi.post("/admin/outbound/tick", null, { timeout: 120000 }).then((r) => r.data);
export const runLearning = () => adminApi.post("/admin/outbound/learn", null, { timeout: 120000 }).then((r) => r.data);
export const connectInstantly = () => adminApi.post("/admin/outbound/instantly/connect").then((r) => r.data);

export const fetchReviewQueue = () => adminApi.get("/admin/outbound/review", { fresh: true }).then((r) => r.data);
export const resolveReply = (id, label) => adminApi.post(`/admin/outbound/replies/${id}/resolve`, { label }, { timeout: 60000 }).then((r) => r.data);
export const fetchDeliverability = () => adminApi.get("/admin/outbound/deliverability", { fresh: true }).then((r) => r.data);
export const fetchLedger = (params) => adminApi.get("/admin/outbound/ledger", { params: clean(params), fresh: true }).then((r) => r.data);
export const recordLedger = (body) => adminApi.post("/admin/outbound/ledger", body).then((r) => r.data);
export const releaseLedger = (key) => adminApi.post(`/admin/outbound/ledger/${encodeURIComponent(key)}/release`).then((r) => r.data);
export const enrichSeamless = (id) => adminApi.post(`/admin/outbound/contacts/${id}/enrich-seamless`, null, { timeout: 90000 }).then((r) => r.data);
export const fetchCountryPolicies = () => adminApi.get("/admin/compliance/country-policies", { fresh: true }).then((r) => r.data);
export const fetchRetention = () => adminApi.get("/admin/compliance/retention", { fresh: true }).then((r) => r.data);

// --- Tools & MCP (tool registry, policy layer, MCP tokens) ---------------------------------
export const fetchTools = () => adminApi.get("/admin/tools", { fresh: true }).then((r) => r.data);
export const routeTools = (q, surface = "mcp") => adminApi.get("/admin/tools/route", { params: { q, surface }, fresh: true }).then((r) => r.data);
export const dryRunTool = (tool, args) => adminApi.post("/admin/tools/dry-run", { tool, args }).then((r) => r.data);
export const executeTool = (tool, args, confirm_token) => adminApi.post("/admin/tools/execute", { tool, args, confirm_token }, { timeout: 90000 }).then((r) => r.data);
export const fetchToolAudit = (params) => adminApi.get("/admin/tools/audit", { params: clean(params), fresh: true }).then((r) => r.data);
export const saveToolPolicy = (body) => adminApi.put("/admin/tools/policy", body).then((r) => r.data);
export const fetchMcpTokens = () => adminApi.get("/admin/tools/mcp-tokens", { fresh: true }).then((r) => r.data);
export const createMcpToken = (body) => adminApi.post("/admin/tools/mcp-tokens", body, { secret: true }).then((r) => r.data);
export const revokeMcpToken = (jti) => adminApi.delete(`/admin/tools/mcp-tokens/${jti}`);
export const runRouterEval = () => adminApi.get("/admin/tools/router-eval", { fresh: true, timeout: 60000 }).then((r) => r.data);

// --- Compliance and operations ---------------------------------------------------------
export const fetchOutboundSettings = () => adminApi.get("/admin/compliance/settings", { fresh: true }).then((r) => r.data);
export const saveOutboundSettings = (body) => adminApi.put("/admin/compliance/settings", body).then((r) => r.data);
export const fetchSuppression = (params) => adminApi.get("/admin/compliance/suppression", { params: clean(params), fresh: true }).then((r) => r.data);
export const addSuppression = (body) => adminApi.post("/admin/compliance/suppression", body).then((r) => r.data);
export const removeSuppression = (hash) => adminApi.delete(`/admin/compliance/suppression/${hash}`).then((r) => r.data);
export const fetchLia = () => adminApi.get("/admin/compliance/lia", { fresh: true }).then((r) => r.data);
export const createLia = (body) => adminApi.post("/admin/compliance/lia", body).then((r) => r.data);
export const signLia = (id) => adminApi.post(`/admin/compliance/lia/${id}/sign`).then((r) => r.data);
export const revokeLia = (id) => adminApi.post(`/admin/compliance/lia/${id}/revoke`).then((r) => r.data);
export const requestErasure = (email) => adminApi.post("/admin/compliance/erasure", { email, confirm: true }, { timeout: 120000 }).then((r) => r.data);
export const fetchErasures = () => adminApi.get("/admin/compliance/erasure", { fresh: true }).then((r) => r.data);
export const fetchOpsHealth = (opts = {}) => adminApi.get("/admin/ops/health", { fresh: true, ...opts }).then((r) => r.data);
export const fetchIntegrations = () => adminApi.get("/admin/ops/integrations", { fresh: true }).then((r) => r.data);
export const saveIntegrations = (body) => adminApi.put("/admin/ops/integrations", body).then((r) => r.data);
export const testIntegrations = () => adminApi.post("/admin/ops/integrations/test", null, { timeout: 60000 }).then((r) => r.data);
export const retryOutbox = (id) => adminApi.post(`/admin/ops/outbox/${id}/retry`).then((r) => r.data);
export const runOpsTick = () => adminApi.post("/admin/ops/tick", null, { timeout: 180000 }).then((r) => r.data);

// Access control (Settings > Access) and the per-user home dashboard.
export const fetchAccess = () => adminApi.get("/admin/access", { fresh: true }).then((r) => r.data);
export const saveAccess = (body) => adminApi.put("/admin/access", body).then((r) => r.data);
export const saveUserAccess = (id, body) => adminApi.put(`/admin/access/users/${id}`, body).then((r) => r.data);
export const fetchHome = (view) => adminApi.get("/admin/home", { params: view ? { view } : {}, fresh: true }).then((r) => r.data);
// EchoLocate journey (pipeline.py): every stage, gate, waiting task and connector in one read; badges for the sidebar.
export const fetchPipeline = (opts = {}) => adminApi.get("/admin/pipeline", { fresh: opts.fresh }).then((r) => r.data);
export const fetchPipelineBadges = () => adminApi.get("/admin/pipeline/badges", { fresh: true }).then((r) => r.data);
// Go-live readiness (sandbox and live checklists) and the weekly signal-weight review.
export const fetchReadiness = () => adminApi.get("/admin/pipeline/readiness", { fresh: true, timeout: 30000 }).then((r) => r.data);
export const fetchLearning = () => adminApi.get("/admin/outbound/learn", { fresh: true }).then((r) => r.data);
export const decideLearning = (id, approve) => adminApi.post(`/admin/outbound/learn/proposals/${id}`, { approve }).then((r) => r.data);
export const saveLearningSettings = (body) => adminApi.put("/admin/outbound/learn/settings", body).then((r) => r.data);

// Data accuracy (Radar), product fit, persona first touch and the weekly intelligence review.
export const confirmAccountFields = (id, fields, audit = false) => adminApi.post(`/admin/radar/accounts/${id}/confirm`, { fields, audit }).then((r) => r.data);
export const fetchRadarLookalikes = () => adminApi.get("/admin/radar/lookalikes").then((r) => r.data);
export const fetchRadarHealth = () => adminApi.get("/admin/radar/health", { fresh: true }).then((r) => r.data);
export const fetchRadarOrigins = () => adminApi.get("/admin/radar/origins", { fresh: true }).then((r) => r.data);
export const fetchAccuracy = (days = 90) => adminApi.get("/admin/radar/accuracy", { params: { days }, fresh: true }).then((r) => r.data);
export const fetchAccuracyAudit = (n = 15) => adminApi.get("/admin/radar/accuracy/audit", { params: { n }, fresh: true }).then((r) => r.data);
export const fetchContactBrief = (id) => adminApi.get(`/admin/outbound/contacts/${id}/brief`, { fresh: true, timeout: 60000 }).then((r) => r.data);
export const fetchIntelligence = () => adminApi.get("/admin/intelligence", { fresh: true }).then((r) => r.data);
export const runIntelligenceReview = () => adminApi.post("/admin/intelligence/review", {}, { timeout: 120000 }).then((r) => r.data);
export const saveIntelligenceSettings = (body) => adminApi.put("/admin/intelligence/settings", body).then((r) => r.data);
export const applyIntelligence = () => adminApi.post("/admin/intelligence/apply").then((r) => r.data);
export const revertTuning = (id) => adminApi.post(`/admin/intelligence/tuning/${id}/revert`).then((r) => r.data);

// Phone numbers: a contact's direct line or mobile, and the account's published numbers.
export const findContactPhone = (id) => adminApi.post(`/admin/outbound/contacts/${id}/find-phone`, null, { timeout: 120000 }).then((r) => r.data);
export const findAccountPhones = (id) => adminApi.post(`/admin/radar/accounts/${id}/phones`, null, { timeout: 120000 }).then((r) => r.data);

// --- CRM (Digiprise deals, companies, contacts) ---------------------------------------------------------------------
const crmParams = (p) => {
  const out = {};
  Object.entries(p || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return;
    out[k] = Array.isArray(v) ? v.join("|") : v;
  });
  return out;
};
export const fetchCrmMeta = () => adminApi.get("/admin/crm/meta").then((r) => r.data);
export const fetchCrmOverview = (p) => adminApi.get("/admin/crm/overview", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmDeals = (p) => adminApi.get("/admin/crm/deals", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmDeal = (id) => adminApi.get(`/admin/crm/deals/${id}`, { fresh: true }).then((r) => r.data);
export const patchCrmDeal = (id, body) => adminApi.patch(`/admin/crm/deals/${id}`, body).then((r) => r.data);
export const createCrmDeal = (body) => adminApi.post("/admin/crm/deals", body).then((r) => r.data);
export const fetchCrmAnalytics = (p) => adminApi.get("/admin/crm/analytics", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmMovement = (p) => adminApi.get("/admin/crm/movement", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmQuality = () => adminApi.get("/admin/crm/quality").then((r) => r.data);
export const fetchCrmCompanies = (p) => adminApi.get("/admin/crm/companies", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmCompany = (id) => adminApi.get(`/admin/crm/companies/${id}`).then((r) => r.data);
export const fetchCrmContacts = (p) => adminApi.get("/admin/crm/contacts", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmLookup = (p) => adminApi.get("/admin/crm/lookup", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmReports = () => adminApi.get("/admin/crm/reports", { fresh: true }).then((r) => r.data);
export const saveCrmReport = (body, id) => (id ? adminApi.put(`/admin/crm/reports/${id}`, body) : adminApi.post("/admin/crm/reports", body)).then((r) => r.data);
export const deleteCrmReport = (id) => adminApi.delete(`/admin/crm/reports/${id}`);
export const crmExport = (kind, p) => adminApi.get(`/admin/crm/export/${kind}.csv`, { params: crmParams(p), responseType: "blob" }).then((r) => r.data);
export const fetchCrmSettings = () => adminApi.get("/admin/crm/settings", { fresh: true }).then((r) => r.data);
export const saveCrmSettings = (body) => adminApi.put("/admin/crm/settings", body).then((r) => r.data);
export const fetchCrmImports = () => adminApi.get("/admin/crm/imports", { fresh: true }).then((r) => r.data);
export const relinkCrm = () => adminApi.post("/admin/crm/relink").then((r) => r.data);
export const approveCrmImport = (id, note) => adminApi.post(`/admin/crm/imports/${id}/approve`, { note }).then((r) => r.data);
export const rejectCrmImport = (id, note) => adminApi.post(`/admin/crm/imports/${id}/reject`, { note }).then((r) => r.data);
export const resumeCrmImport = (id) => adminApi.post(`/admin/crm/imports/${id}/resume`).then((r) => r.data);
export const cancelCrmImport = (id) => adminApi.post(`/admin/crm/imports/${id}/cancel`).then((r) => r.data);
export const fetchCrmStatus = () => adminApi.get("/admin/crm/status", { fresh: true }).then((r) => r.data);

// CRM v2: pipelines, products, deal writes, links, accounts and contacts (spec section 7).
export const fetchCrmPipelines = () => adminApi.get("/admin/crm/pipelines").then((r) => r.data);
export const fetchCrmProducts = () => adminApi.get("/admin/crm/products").then((r) => r.data);
export const suggestCrmProducts = (body) => adminApi.post("/admin/crm/products/suggest", body).then((r) => r.data);
export const moveCrmDeal = (id, body) => adminApi.post(`/admin/crm/deals/${id}/move`, body).then((r) => r.data);
export const addCrmLine = (id, body) => adminApi.post(`/admin/crm/deals/${id}/lines`, body).then((r) => r.data);
export const patchCrmLine = (id, lineId, body) => adminApi.patch(`/admin/crm/deals/${id}/lines/${lineId}`, body).then((r) => r.data);
export const deleteCrmLine = (id, lineId) => adminApi.delete(`/admin/crm/deals/${id}/lines/${lineId}`).then((r) => r.data);
export const crmDealApproval = (id, body) => adminApi.post(`/admin/crm/deals/${id}/approval`, body).then((r) => r.data);
export const fetchCrmQuotas = (p) => adminApi.get("/admin/crm/quotas", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmOrganizations = (p) => adminApi.get("/admin/crm/organizations", { params: crmParams(p) }).then((r) => r.data);
export const fetchCrmOrganization = (id) => adminApi.get(`/admin/crm/organizations/${id}`).then((r) => r.data);
export const createCrmCompany = (body) => adminApi.post("/admin/crm/companies", body).then((r) => r.data);
export const createCrmContact = (body) => adminApi.post("/admin/crm/contacts", body).then((r) => r.data);
export const createCrmOrganization = (body) => adminApi.post("/admin/crm/organizations", body).then((r) => r.data);
export const fetchCrmContact = (id) => adminApi.get(`/admin/crm/contacts/${id}`).then((r) => r.data);
export const createCrmLink = (body) => adminApi.post("/admin/crm/links", body).then((r) => r.data);
export const patchCrmLink = (id, body) => adminApi.patch(`/admin/crm/links/${id}`, body).then((r) => r.data);
export const deleteCrmLink = (id) => adminApi.delete(`/admin/crm/links/${id}`).then((r) => r.data);
export const fetchCrmLinks = (entity) => adminApi.get("/admin/crm/links", { params: { entity }, fresh: true }).then((r) => r.data);
export const patchCrmCompany = (id, body) => adminApi.patch(`/admin/crm/companies/${id}`, body).then((r) => r.data);
export const mergeCrmCompanies = (body) => adminApi.post("/admin/crm/companies/merge", body).then((r) => r.data);
export const patchCrmContact = (id, body) => adminApi.patch(`/admin/crm/contacts/${id}`, body).then((r) => r.data);
export const mergeCrmContacts = (body) => adminApi.post("/admin/crm/contacts/merge", body).then((r) => r.data);
export const patchCrmOrganization = (id, body) => adminApi.patch(`/admin/crm/organizations/${id}`, body).then((r) => r.data);
export const mergeCrmOrganizations = (body) => adminApi.post("/admin/crm/organizations/merge", body).then((r) => r.data);
export const createCrmOrgAccount = (id, body) => adminApi.post(`/admin/crm/organizations/${id}/accounts`, body).then((r) => r.data);
// The Needs linking and Needs product lines queues, and the repair runs (dry run, apply, undo).
export const fetchCrmLinkReview = (p) => adminApi.get("/admin/crm/review/links", { params: crmParams(p), fresh: true }).then((r) => r.data);
export const reviewCrmLink = (id, body) => adminApi.post(`/admin/crm/review/links/${id}`, body).then((r) => r.data);
export const fetchCrmProductReview = (p) => adminApi.get("/admin/crm/review/products", { params: crmParams(p), fresh: true }).then((r) => r.data);
export const reviewCrmProducts = (dealId, body) => adminApi.post(`/admin/crm/review/products/${dealId}`, body).then((r) => r.data);
export const startCrmRepair = (kind, body) => adminApi.post(`/admin/crm/repair/${kind}`, body).then((r) => r.data);
export const fetchCrmRepairRuns = () => adminApi.get("/admin/crm/repair/runs", { fresh: true }).then((r) => r.data);
export const fetchCrmRepairRun = (id) => adminApi.get(`/admin/crm/repair/runs/${id}`, { fresh: true }).then((r) => r.data);
export const undoCrmRepair = (id) => adminApi.post(`/admin/crm/repair/runs/${id}/undo`).then((r) => r.data);
// Settings > CRM: pipelines and stage %, products and product lines, weighting, quotas.
export const saveCrmPipelines = (pipelines) => adminApi.put("/admin/crm/pipelines", { pipelines }).then((r) => r.data);
export const fetchCrmProductsAll = () => adminApi.get("/admin/crm/products", { params: { include_inactive: true }, fresh: true }).then((r) => r.data);
export const createCrmProduct = (body) => adminApi.post("/admin/crm/products", body).then((r) => r.data);
export const patchCrmProduct = (id, body) => adminApi.patch(`/admin/crm/products/${id}`, body).then((r) => r.data);
export const saveCrmProductLines = (lines) => adminApi.put("/admin/crm/product-lines", { lines }).then((r) => r.data);
export const fetchCrmWeighting = () => adminApi.get("/admin/crm/weighting", { fresh: true }).then((r) => r.data);
export const saveCrmWeighting = (body) => adminApi.put("/admin/crm/weighting", body).then((r) => r.data);
export const saveCrmQuotas = (quotas) => adminApi.put("/admin/crm/quotas", { quotas }).then((r) => r.data);

// Endpoints of the work and insights step (spec section 5): home, search, tasks, activities, signals. Until the server
// has them they answer 404; callers then build the same view from the endpoints above. A 404 is remembered for the
// session, so a missing endpoint is asked once, not on every screen.
const missing = new Set();
const optional = (key, req) => {
  if (missing.has(key)) return Promise.resolve(null);
  return req().then((r) => r.data).catch((e) => {
    if (e?.response?.status === 404 || e?.response?.status === 405) {
      // A 404 with a detail is a real "not found" from a route that exists; only a bare one means no route.
      if (!e.response.data?.detail || e.response.data.detail === "Not Found") { missing.add(key); return null; }
    }
    throw e;
  });
};
export const crmHasEndpoint = (key) => !missing.has(key);
export const fetchCrmHome = (p) => optional("home", () => adminApi.get("/admin/crm/home", { params: crmParams(p) }));
export const fetchCrmSearch = (q) => optional("search", () => adminApi.get("/admin/crm/search", { params: { q } }));
export const fetchCrmTasks = (p) => optional("tasks", () => adminApi.get("/admin/crm/tasks", { params: crmParams(p), fresh: true }));
export const createCrmTask = (body) => adminApi.post("/admin/crm/tasks", body).then((r) => r.data);
export const patchCrmTask = (id, body) => adminApi.patch(`/admin/crm/tasks/${id}`, body).then((r) => r.data);
export const fetchCrmActivities = (p) => optional("activities", () => adminApi.get("/admin/crm/activities", { params: crmParams(p), fresh: true }));
export const createCrmActivity = (body) => adminApi.post("/admin/crm/activities", body).then((r) => r.data);
export const fetchCrmSignals = (p) => optional("signals", () => adminApi.get("/admin/crm/signals", { params: crmParams(p), fresh: true }));
export const fetchCrmForecast = (p) => optional("forecast", () => adminApi.get("/admin/crm/forecast", { params: crmParams(p) }));
export const putCrmForecastCall = (body) => adminApi.put("/admin/crm/forecast/call", body).then((r) => r.data);
export const patchCrmSignal = (id, body) => adminApi.patch(`/admin/crm/signals/${id}`, body).then((r) => r.data);
export const deleteCrmTask = (id) => adminApi.delete(`/admin/crm/tasks/${id}`).then((r) => r.data);
export const fetchCrmActivitySummary = (p) => optional("activities", () => adminApi.get("/admin/crm/activities/summary", { params: crmParams(p), fresh: true }));
export const fetchCrmDataHealth = () => optional("data-health", () => adminApi.get("/admin/crm/data-health", { fresh: true }));
// The report builder: one query (measures x grouping x period, with compare panes), as JSON or CSV.
export const runCrmQuery = (body) => adminApi.post("/admin/crm/query", body, { timeout: 120000 }).then((r) => r.data);
export const crmQueryCsv = (body) => adminApi.post("/admin/crm/query/csv", body, { responseType: "blob", timeout: 120000 }).then((r) => r.data);
export const runCrmReport = (id) => adminApi.get(`/admin/crm/reports/${id}/run`, { fresh: true }).then((r) => r.data);

// Sol for CRM (the copilot): threads, a streamed answer (server-sent events), confirmations, feedback and suggestions.
export const fetchCopilotSettings = () => adminApi.get("/admin/crm/copilot/settings", { fresh: true }).then((r) => r.data);
export const saveCopilotSettings = (body) => adminApi.put("/admin/crm/copilot/settings", body).then((r) => r.data);
export const fetchCopilotThreads = () => adminApi.get("/admin/crm/copilot/threads", { params: { limit: 50 }, fresh: true }).then((r) => r.data);
export const fetchCopilotThread = (id) => adminApi.get(`/admin/crm/copilot/threads/${id}`, { fresh: true }).then((r) => r.data);
export const deleteCopilotThread = (id) => adminApi.delete(`/admin/crm/copilot/threads/${id}`);
export const fetchCopilotSuggestions = () => adminApi.get("/admin/crm/copilot/suggestions", { fresh: true }).then((r) => r.data);
export const confirmCopilotAction = (body) => adminApi.post("/admin/crm/copilot/confirm", body).then((r) => r.data);
export const sendCopilotFeedback = (body) => adminApi.post("/admin/crm/copilot/feedback", body).then((r) => r.data);
/**
 * Ask Sol for CRM. `onEvent(ev)` gets each parsed event ({event:"thread"|"status"|"tool"|"action"|"answer"}, {delta},
 * {done}, {error}). Rejects with { status, code, message } when the server answers with an error (503 = not set up).
 */
export const streamCopilotMessage = async (body, onEvent, signal) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${API}/admin/crm/copilot/messages`, {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    let detail = null;
    try { detail = (await res.json())?.detail; } catch { /* not JSON */ }
    const err = new Error(typeof detail === "string" ? detail : detail?.message || `Sol for CRM answered ${res.status}`);
    Object.assign(err, { status: res.status, code: detail?.code, detail });
    throw err;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i = buf.indexOf("\n\n");
    while (i >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (data) { try { onEvent(JSON.parse(data)); } catch { /* skip a broken line */ } }
      i = buf.indexOf("\n\n");
    }
  }
};
/** Send a file in 4 MB pieces; a dropped piece is retried from where the server says it stopped. */
export const uploadCrmFile = async (file, onProgress) => {
  const { id, chunk_size: size } = (await adminApi.post("/admin/crm/uploads", { filename: file.name, size: file.size })).data;
  let offset = 0;
  while (offset < file.size) {
    const piece = file.slice(offset, offset + size);
    let tries = 0;
    for (;;) {
      try {
        const r = await adminApi.put(`/admin/crm/uploads/${id}`, piece, { params: { offset }, headers: { "Content-Type": "application/octet-stream" }, timeout: 120000 });
        offset = r.data.received;
        break;
      } catch (err) {
        if (++tries >= 5) throw err;
        await new Promise((res) => setTimeout(res, 1500 * tries));
      }
    }
    onProgress?.(Math.min(1, offset / file.size));
  }
  return id;
};
export const previewCrmUpload = (id, body = {}) => adminApi.post(`/admin/crm/uploads/${id}/preview`, body, { timeout: 120000 }).then((r) => r.data);
export const importCrmUpload = (id, body) => adminApi.post(`/admin/crm/uploads/${id}/import`, body).then((r) => r.data);
export const fetchDigiprise = () => adminApi.get("/admin/crm/connection", { fresh: true }).then((r) => r.data);
export const saveDigiprise = (body) => adminApi.put("/admin/crm/connection", body).then((r) => r.data);
export const testDigiprise = () => adminApi.post("/admin/crm/connection/test", null, { timeout: 90000 }).then((r) => r.data);
export const syncDigiprise = (body = {}) => adminApi.post("/admin/crm/connection/sync", body, { timeout: 600000 }).then((r) => r.data);
export const fetchDigipriseLog = () => adminApi.get("/admin/crm/connection/log", { fresh: true }).then((r) => r.data);
// The one Digiprise connection: maps, shadow reconciliation and claim, conflicts, dead letters and health.
export const fetchDigipriseMaps = () => adminApi.get("/admin/crm/connection/maps", { fresh: true }).then((r) => r.data);
export const saveDigipriseMaps = (body) => adminApi.put("/admin/crm/connection/maps", body).then((r) => r.data);
export const seedDigipriseMaps = () => adminApi.post("/admin/crm/connection/maps/seed").then((r) => r.data);
export const fetchDigipriseReconcile = (p) => adminApi.get("/admin/crm/connection/reconcile", { params: crmParams(p), fresh: true }).then((r) => r.data);
export const claimDigiprise = (body = {}) => adminApi.post("/admin/crm/connection/claim", body).then((r) => r.data);
export const fetchDigipriseConflicts = (p) => adminApi.get("/admin/crm/connection/conflicts", { params: crmParams(p), fresh: true }).then((r) => r.data);
export const fetchDigipriseDeadLetters = () => adminApi.get("/admin/crm/connection/dead-letters", { fresh: true }).then((r) => r.data);
export const replayDigiprise = (ids) => adminApi.post("/admin/crm/connection/dead-letters/replay", ids === "all" ? { all: true } : { ids }).then((r) => r.data);
export const fetchDigipriseHealth = () => adminApi.get("/admin/crm/connection/health", { fresh: true }).then((r) => r.data);
export const fetchCore = () => adminApi.get("/admin/core", { fresh: true }).then((r) => r.data);
export const saveCore = (body) => adminApi.put("/admin/core", body).then((r) => r.data);
export const setCoreOwner = (userId, owner) => adminApi.put(`/admin/core/owners/${userId}`, { owner }).then((r) => r.data);

// Database storage (owner only): usage against the plan, automatic clean-up, deleting CRM data.
// The owner's activity log and export alerts (activity.py). Owner only: anyone else gets 404.
export const fetchActivity = (params) => adminApi.get("/admin/activity", { params, fresh: true }).then((r) => r.data);
export const fetchActivityAlerts = () => adminApi.get("/admin/activity/alerts", { fresh: true }).then((r) => r.data);
export const markActivityAlertsSeen = () => adminApi.post("/admin/activity/alerts/seen").then((r) => r.data);
export const fetchStorage = () => adminApi.get("/admin/storage", { fresh: true }).then((r) => r.data);
export const saveStorage = (body) => adminApi.put("/admin/storage", body).then((r) => r.data);
export const cleanStorage = () => adminApi.post("/admin/storage/cleanup", null, { timeout: 300000 }).then((r) => r.data);
// File storage (owner only): uploaded files in an S3-compatible bucket instead of the database.
export const fetchFileStore = () => adminApi.get("/admin/storage/files", { fresh: true }).then((r) => r.data);
export const saveFileStore = (body) => adminApi.put("/admin/storage/files", body).then((r) => r.data);
export const testFileStore = () => adminApi.post("/admin/storage/files/test", null, { timeout: 60000 }).then((r) => r.data);
export const moveFilesNow = () => adminApi.post("/admin/storage/files/move", null, { timeout: 300000 }).then((r) => r.data);
export const deleteCrmData = (confirm) => adminApi.post("/admin/storage/crm/delete", { confirm }, { timeout: 300000 }).then((r) => r.data);

// --- Inbox: MarkHub's own notifications for the signed-in user (the bell in the header) ---
// GET /admin/inbox?since=&unread=1 → { items: [{ id, kind, title, body, link, entity, at, read_at }] }
// GET /admin/inbox/count → { unread }; POST /admin/inbox/read { ids } or { all: true }; GET/PUT /admin/inbox/prefs.
export const fetchInbox = (params = {}) => adminApi.get("/admin/inbox", { params: clean(params), fresh: true }).then((r) => r.data);
export const fetchInboxCount = () => adminApi.get("/admin/inbox/count", { fresh: true }).then((r) => r.data);
export const markInboxRead = (ids) => adminApi.post("/admin/inbox/read", ids === "all" ? { all: true } : { ids }).then((r) => r.data);
// The server answers { kinds: { kind: { label, on } }, digest } and takes { kinds: { kind: bool }, digest }; the bell and
// Settings > CRM read it as { prefs: { kind: "on" | "off" }, kinds: [{ key, label }], digest }.
const inboxPrefsOut = (d) => {
  if (!d || Array.isArray(d.kinds) || !d.kinds) return d;
  const entries = Object.entries(d.kinds);
  return { ...d, prefs: Object.fromEntries(entries.map(([k, v]) => [k, v?.on === false ? "off" : "on"])), kinds: entries.map(([k, v]) => ({ key: k, label: v?.label || k })) };
};
export const fetchInboxPrefs = () => adminApi.get("/admin/inbox/prefs", { fresh: true }).then((r) => inboxPrefsOut(r.data));
export const saveInboxPrefs = (prefs, digest) => adminApi.put("/admin/inbox/prefs", {
  kinds: Object.fromEntries(Object.entries(prefs || {}).map(([k, v]) => [k, v !== "off" && v !== false])), ...(digest !== undefined ? { digest } : {}),
}).then((r) => inboxPrefsOut(r.data));

// Custom CRM fields (admins add and remove them; a removed field is kept 30 days and can be restored).
export const fetchCrmFields = () => adminApi.get("/admin/crm/fields", { fresh: true }).then((r) => r.data);
export const addCrmField = (body) => adminApi.post("/admin/crm/fields", body).then((r) => r.data);
export const changeCrmField = (obj, key, body) => adminApi.patch(`/admin/crm/fields/${obj}/${key}`, body).then((r) => r.data);
export const removeCrmField = (obj, key) => adminApi.delete(`/admin/crm/fields/${obj}/${key}`).then((r) => r.data);
export const fetchCrmFieldBackups = () => adminApi.get("/admin/crm/fields/backups", { fresh: true }).then((r) => r.data);
export const restoreCrmField = (id) => adminApi.post(`/admin/crm/fields/backups/${id}/restore`).then((r) => r.data);
export const saveCustomValues = (obj, id, values) => adminApi.put(`/admin/crm/custom/${obj}/${id}`, { values }).then((r) => r.data);
