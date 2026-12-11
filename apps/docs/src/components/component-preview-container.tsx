import type { CSSProperties } from "react"
import { cn } from "cn"

type ComponentPreviewContainerProps = {
  align?: "center" | "start" | "end"
  minHeight?: string | undefined
  isBgSolid?: boolean | undefined
  description?: string | undefined
  hideCode?: boolean | undefined
  name: string
} & React.HTMLAttributes<HTMLDivElement>

export function ComponentPreviewContainer({
  align = "center",
  children,
  className,
  description,
  hideCode = false,
  isBgSolid = false,
  minHeight,
  name,
  style,
  ...props
}: React.PropsWithChildren<ComponentPreviewContainerProps>) {
  const minHeightStyle: CSSProperties & {
    "--preview-min-height": string | undefined
  } = { "--preview-min-height": minHeight }
  const alignmentClasses = {
    center: "items-center justify-center",
    end: "items-end justify-end",
    start: "items-start justify-start"
  }

  return (
    <div
      className={cn(
        "component-preview-container group relative my-4 w-full contain-content",
        className
      )}
      data-name={name}
      style={style}
      {...props}
    >
      {!!description && (
        <p className="text-muted-foreground mb-2 text-sm">{description}</p>
      )}

      {/* Preview Section */}
      <div
        data-name={name}
        className={cn(
          "preview not-prose relative min-h-[350px] w-full overflow-hidden rounded-xl border border-separator p-4 sm:p-10",
          isBgSolid && "bg-background",
          alignmentClasses[align],
          "flex"
        )}
      >
        <div
          className="flex min-h-(--preview-min-height) w-full items-center justify-center"
          style={minHeightStyle}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
