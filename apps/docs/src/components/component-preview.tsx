import { Suspense } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { demos } from "@/demos"
import { cn } from "cn"
import { ComponentPreviewContainer } from "./component-preview-container"

type ComponentPreviewProps = {
  name: string
  align?: "center" | "start" | "end"
  isBgSolid?: boolean
  description?: string
  hideCode?: boolean
  minHeight?: string
} & React.HTMLAttributes<HTMLDivElement>

export function ComponentPreview({
  align = "center",
  className,
  description,
  hideCode = false,
  isBgSolid = false,
  minHeight,
  name,
  ...props
}: ComponentPreviewProps) {
  const Component = demos[name]

  if (!Component) {
    return (
      <div
        className={cn(
          "my-4 rounded-md border border-destructive/30 bg-destructive/10 p-4",
          className
        )}
      >
        <p className="text-sm text-destructive">
          Component demo &quot;{name}&quot; not found. Make sure the demo is
          registered in the demos index.
        </p>
      </div>
    )
  }

  return (
    <ComponentPreviewContainer
      align={align}
      className={className}
      description={description}
      hideCode={hideCode}
      isBgSolid={isBgSolid}
      minHeight={minHeight}
      name={name}
      {...props}
    >
      <Suspense
        fallback={
          <Skeleton
            aria-label="Loading demo"
            className="h-32 w-full max-w-md"
            role="status"
          />
        }
      >
        <Component />
      </Suspense>
    </ComponentPreviewContainer>
  )
}
