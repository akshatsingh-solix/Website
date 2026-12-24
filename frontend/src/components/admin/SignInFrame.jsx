// The sign-in screen's frame: the stage on the left with the accounts fan, the sheet on the right with the form.
// When someone signs in, `leaving` opens it: the fan spreads out and the sheet drops away, and MarkHub's own rail,
// top bar and sheet slide into the same places (AdminLayout reads sessionStorage.markhub_enter).
import { useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { EASE } from "@/components/admin/motion";
import { MarkHubLockup } from "@/components/admin/MarkHubBrand";

/** How long the sign-in screen takes to open, in seconds. */
export const LEAVE = 0.55;

// A drawing, not data: nobody is signed in yet, so it shows the shape of Radar's picture with no names or numbers.
const RINGS = [
  { r: 196, n: 15, size: 3, color: "#4a5a70" }, { r: 268, n: 26, size: 3, color: "#7d90a8" }, { r: 344, n: 36, size: 3.5, color: "#7d90a8" },
  { r: 424, n: 40, size: 4, color: "#4aa8dc" }, { r: 506, n: 28, size: 4.5, color: "#4aa8dc" }, { r: 586, n: 13, size: 5.5, color: "#beee33" },
];
const W = 1240;
const CY = 640;
const jitter = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x) - 0.5; };

const Fan = ({ leaving }) => {
  const reduce = useReducedMotion();
  const dots = useMemo(() => RINGS.flatMap((ring, k) => Array.from({ length: ring.n }, (_, i) => {
    const a = Math.PI * (0.03 + 0.94 * ((i + 0.5 + jitter(i, k) * 0.7) / ring.n));
    const r = ring.r + jitter(i, k + 9) * 46;
    return { x: W / 2 - Math.cos(a) * r, y: CY - Math.sin(a) * r, ring: k, i, a };
  })), []);
  return (
    <svg viewBox={`0 0 ${W} ${CY}`} preserveAspectRatio="xMidYMax slice" className="h-full w-full" aria-hidden="true">
      {RINGS.map((ring, k) => (
        <motion.path key={ring.r} d={`M${W / 2 - ring.r - 34} ${CY}a${ring.r + 34} ${ring.r + 34} 0 0 1 ${2 * (ring.r + 34)} 0`} fill="none" stroke="#a3b3c8" strokeOpacity="0.16"
          initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1, opacity: leaving ? 0 : 1 }} transition={{ duration: leaving ? 0.25 : 1.4, ease: EASE, delay: leaving ? 0 : 0.08 * k }} />
      ))}
      {Array.from({ length: 7 }, (_, i) => Math.PI * ((i + 1) / 8)).map((a) => (
        <motion.line key={a} x1={W / 2 - Math.cos(a) * 160} y1={CY - Math.sin(a) * 160} x2={W / 2 - Math.cos(a) * 620} y2={CY - Math.sin(a) * 620} stroke="#a3b3c8" strokeOpacity="0.1"
          initial={reduce ? false : { opacity: 0 }} animate={{ opacity: leaving ? 0 : 1 }} transition={{ duration: 0.4, delay: leaving ? 0 : 0.5 }} />
      ))}
      {dots.map((d) => {
        // Each dot arrives from further out along its own ray; on leaving, the whole field spreads past the edges.
        const out = (n) => ({ x: -Math.cos(d.a) * n, y: -Math.sin(d.a) * n });
        return (
          <motion.circle key={`${d.ring}-${d.i}`} cx={d.x} cy={d.y} r={RINGS[d.ring].size} fill={RINGS[d.ring].color}
            initial={reduce ? false : { ...out(110), opacity: 0 }} animate={leaving && !reduce ? { ...out(260 + d.ring * 40), opacity: 0 } : { x: 0, y: 0, opacity: 1 }}
            transition={leaving ? { duration: LEAVE, ease: [0.5, 0, 0.75, 0] } : { duration: 1.1, ease: EASE, delay: 0.15 + d.ring * 0.09 + (d.i / RINGS[d.ring].n) * 0.45 }} />
        );
      })}
    </svg>
  );
};

export const SignInFrame = ({ children, leaving = false, testId }) => {
  const reduce = useReducedMotion();
  return (
    <div className="relative grid min-h-screen grid-rows-[minmax(200px,34vh)_1fr] overflow-hidden bg-[#0d192d] lg:grid-cols-[minmax(0,1fr)_minmax(480px,43vw)] lg:grid-rows-1" data-testid={testId}>
      <div className="dark relative min-w-0 overflow-hidden text-white">
        <div className="absolute inset-0 max-lg:top-16 lg:top-[24%]"><Fan leaving={leaving} /></div>
        <div className="relative px-5 pt-5 sm:px-8 sm:pt-6 lg:px-10 lg:pt-8">
          <MarkHubLockup />
          <motion.p className="mt-14 hidden max-w-[12em] font-display text-[40px] leading-[46px] tracking-[-0.02em] lg:block" initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: leaving ? 0 : 1, y: 0 }} transition={{ duration: leaving ? 0.2 : 0.7, ease: EASE, delay: leaving ? 0 : 0.2 }}>Leads, Radar and outbound, live</motion.p>
        </div>
      </div>
      <motion.div className="relative z-10 flex min-w-0 flex-col justify-start rounded-t-3xl bg-background px-5 py-9 text-foreground sm:px-10 lg:m-4 lg:ml-0 lg:justify-center lg:rounded-3xl lg:px-14"
        initial={reduce ? false : { opacity: 0, y: 32 }} animate={leaving && !reduce ? { opacity: 0, y: "55%" } : { opacity: 1, y: 0 }}
        transition={leaving ? { duration: LEAVE, ease: [0.5, 0, 0.75, 0] } : { duration: 0.7, ease: EASE, delay: 0.1 }}>
        <div className="mx-auto w-full max-w-[400px]">{children}</div>
      </motion.div>
    </div>
  );
};
