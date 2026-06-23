"use client"

import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { X } from "lucide-react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/components/cn"

const Sheet = Dialog.Root
const SheetTrigger = Dialog.Trigger
const SheetClose = Dialog.Close
const SheetPortal = Dialog.Portal

const SheetOverlay = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<typeof Dialog.Backdrop>
>(({ className, ...props }, ref) => (
  <Dialog.Backdrop
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-ink/40 data-[open]:animate-in data-[closed]:animate-out data-[open]:fade-in-0 data-[closed]:fade-out-0",
      className
    )}
    {...props}
  />
))
SheetOverlay.displayName = "SheetOverlay"

const sheetVariants = cva(
  "fixed z-50 flex h-full flex-col bg-bg-raised shadow-sm outline-none transition-transform duration-300 ease-out",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b border-line translate-y-[-100%] data-[open]:translate-y-0 data-[closed]:translate-y-[-100%]",
        bottom:
          "inset-x-0 bottom-0 border-t border-line translate-y-full data-[open]:translate-y-0 data-[closed]:translate-y-full",
        left: "inset-y-0 left-0 w-screen border-r border-line translate-x-[-100%] data-[open]:translate-x-0 data-[closed]:translate-x-[-100%] lg:w-[min(480px,90vw)]",
        right:
          "inset-y-0 right-0 w-screen border-l border-line translate-x-full data-[open]:translate-x-0 data-[closed]:translate-x-full lg:w-[min(480px,90vw)]",
      },
    },
    defaultVariants: {
      side: "right",
    },
  }
)

const SheetContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<typeof Dialog.Popup> & VariantProps<typeof sheetVariants>
>(({ className, children, side = "right", ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <Dialog.Popup
      ref={ref}
      className={cn(sheetVariants({ side }), className)}
      {...props}
    >
      {children}
      <Dialog.Close className="absolute right-4 top-4 inline-flex size-8 items-center justify-center rounded-full border border-line text-ink-3 transition hover:bg-bg-sunk">
        <X className="size-4" />
        <span className="sr-only">关闭</span>
      </Dialog.Close>
    </Dialog.Popup>
  </SheetPortal>
))
SheetContent.displayName = "SheetContent"

function SheetHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-1 border-b border-line-soft px-6 py-5", className)}
      {...props}
    />
  )
}

function SheetFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("mt-auto flex flex-col-reverse gap-2 px-6 py-5 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  )
}

const SheetTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentProps<typeof Dialog.Title>
>(({ className, ...props }, ref) => (
  <Dialog.Title
    ref={ref}
    className={cn("pr-10 text-[20px] font-semibold text-ink-2", className)}
    {...props}
  />
))
SheetTitle.displayName = "SheetTitle"

const SheetDescription = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentProps<typeof Dialog.Description>
>(({ className, ...props }, ref) => (
  <Dialog.Description
    ref={ref}
    className={cn("text-sm text-ink-3", className)}
    {...props}
  />
))
SheetDescription.displayName = "SheetDescription"

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
}
