// The navy stage at the top of every MarkHub screen. The layout owns the stage element; a page puts its title, its
// main actions and its one strong picture there with <StageHead> or <Stage>, wherever they sit in the page's own code.
// They render through a portal, so state, context and events work as if they were still inside the page.
import { createContext, useContext } from "react";
import { createPortal } from "react-dom";
import { motion, useIsPresent, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { EASE } from "@/components/admin/motion";

const StageContext = createContext(null);
export const StageProvider = StageContext.Provider;

/** Puts its children on the stage. `order` sorts several pieces from nested pages (the heading is 0, a picture 10). */
export const Stage = ({ order = 10, className, children, testId }) => {
  const el = useContext(StageContext);
  const here = useIsPresent(); // false while the page is leaving, so the stage leaves with it
  const reduce = useReducedMotion();
  const body = (
    <motion.div className={cn("min-w-0", className)} style={{ order }} data-testid={testId}
      initial={reduce ? false : { opacity: 0, y: 10 }} animate={here ? { opacity: 1, y: 0 } : { opacity: 0, y: reduce ? 0 : -6 }}
      transition={{ duration: here ? 0.45 : 0.16, ease: EASE, delay: here && !reduce ? Math.min(order, 12) * 0.006 : 0 }}>
      {children}
    </motion.div>
  );
  return el ? createPortal(body, el) : el === undefined ? body : null;
};

/** A screen's title row: what this screen is, one line about it, and its main actions on the right. */
export const StageHead = ({ title, sub, actions, children, testId, order = 0, titleClassName }) => (
  <Stage order={order} testId={testId}>
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 max-w-full">
        <h1 className={cn("font-display text-[28px] leading-9 sm:text-[32px] sm:leading-10", titleClassName)}>{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-[15px] leading-[22px] text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </Stage>
);
