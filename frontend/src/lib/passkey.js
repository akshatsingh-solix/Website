// Passkeys in the browser (WebAuthn): turns the server's JSON options into what navigator.credentials needs, and the
// device's answer back into JSON. The server (sign_in.py) checks everything; this file only carries bytes.
const toBytes = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const toB64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const passkeysSupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

const creds = (list) => (list || []).map((c) => ({ ...c, id: toBytes(c.id) }));

export async function createPasskey(options) {
  const publicKey = { ...options, challenge: toBytes(options.challenge), user: { ...options.user, id: toBytes(options.user.id) }, excludeCredentials: creds(options.excludeCredentials) };
  const c = await navigator.credentials.create({ publicKey });
  return {
    id: c.id, rawId: toB64u(c.rawId), type: c.type,
    response: {
      clientDataJSON: toB64u(c.response.clientDataJSON),
      attestationObject: toB64u(c.response.attestationObject),
      transports: c.response.getTransports ? c.response.getTransports() : [],
    },
  };
}

export async function getPasskey(options) {
  const publicKey = { ...options, challenge: toBytes(options.challenge), allowCredentials: creds(options.allowCredentials) };
  const c = await navigator.credentials.get({ publicKey });
  return {
    id: c.id, rawId: toB64u(c.rawId), type: c.type,
    response: {
      clientDataJSON: toB64u(c.response.clientDataJSON),
      authenticatorData: toB64u(c.response.authenticatorData),
      signature: toB64u(c.response.signature),
      userHandle: c.response.userHandle ? toB64u(c.response.userHandle) : null,
    },
  };
}

// A cancelled or timed-out prompt is not an error worth showing.
export const passkeyCancelled = (e) => e && (e.name === "NotAllowedError" || e.name === "AbortError");

// The security check before choosing a password (sign_in.py captcha): find the number whose SHA-256 with the
// server's salt matches. About a second of work, done in this browser; nothing goes to an outside service.
export async function solveCaptcha(ch) {
  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  for (let start = 0; start <= ch.max; start += 2000) {
    const batch = [];
    for (let n = start; n < Math.min(start + 2000, ch.max + 1); n++) batch.push(crypto.subtle.digest("SHA-256", enc.encode(ch.salt + n)).then((d) => [n, hex(d)]));
    const hit = (await Promise.all(batch)).find(([, h]) => h === ch.challenge);
    if (hit) return { salt: ch.salt, challenge: ch.challenge, expires: ch.expires, signature: ch.signature, number: hit[0] };
  }
  throw new Error("The security check couldn't be solved. Reload the page and try again.");
}
