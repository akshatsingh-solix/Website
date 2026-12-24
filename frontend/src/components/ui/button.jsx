import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-[background-color,color,border-color,transform,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 active:translate-y-0",
  {
    variants: {
      variant: {
        // Solix Red with a lit liquid-glass rim (index.css .liquid-glass).
        default:
          "btn-sheen liquid-glass liquid-glass-red bg-primary text-primary-foreground hover:bg-ember-deep hover:-translate-y-0.5 hover:shadow-[0_12px_30px_-10px_rgba(237,36,35,0.6)]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        outline:
          "border border-line/15 bg-transparent text-foreground hover:border-line/40 hover:bg-line/5",
        // Secondary action as a liquid-glass pill: light on the editorial
        // canvas, navy inside a .dark section. No backdrop blur, so it is
        // safe over the live canvases.
        glass:
          "liquid-glass liquid-glass-auto text-foreground hover:-translate-y-0.5",
        secondary:
          "bg-foreground text-background hover:bg-foreground/90 hover:-translate-y-0.5",
        ghost: "text-muted-foreground hover:bg-line/5 hover:text-foreground",
        link: "text-primary-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-5 py-2",
        sm: "h-8 px-3.5 text-xs",
        lg: "h-12 px-7 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      // Lets MarkHub (html.admin-ui) give the same buttons its own shape; the public site doesn't read these.
      data-btn={variant || "default"} data-size={size || "default"}
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props} />
  );
})
Button.displayName = "Button"

export { Button, buttonVariants }
