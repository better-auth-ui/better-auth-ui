import type { Html } from "effect/ui/html"

type CardOptions = {
  readonly size?: "default" | "sm"
  readonly className?: string
}

export function card<Msg>(
  h: Pick<Html.Tags<Msg>, "section">,
  { size = "default", className }: CardOptions = {}
) {
  return h.section
    .attrs({ "data-slot": "card", "data-size": size })
    .class(
      "group/card flex flex-col gap-4 overflow-hidden rounded-xl bg-card py-4 text-sm text-card-foreground ring-1 ring-foreground/10 has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:gap-3 data-[size=sm]:py-3 data-[size=sm]:has-data-[slot=card-footer]:pb-0 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl",
      className
    )
}

export function cardHeader<Msg>(h: Pick<Html.Tags<Msg>, "div">) {
  return h.div
    .attr("data-slot", "card-header")
    .class(
      "group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-4 group-data-[size=sm]/card:px-3 has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-4 group-data-[size=sm]/card:[.border-b]:pb-3"
    )
}

export function cardTitle<Msg>(h: Pick<Html.Tags<Msg>, "h1">) {
  return h.h1
    .attr("data-slot", "card-title")
    .class(
      "font-heading group-data-[size=sm]/card:text-sm text-xl font-semibold"
    )
}

export function cardContent<Msg>(h: Pick<Html.Tags<Msg>, "div">) {
  return h.div
    .attr("data-slot", "card-content")
    .class("px-4 group-data-[size=sm]/card:px-3")
}

export function cardFooter<Msg>(h: Pick<Html.Tags<Msg>, "div">) {
  return h.div
    .attr("data-slot", "card-footer")
    .class(
      "flex items-center rounded-b-xl border-t bg-muted/50 p-4 group-data-[size=sm]/card:p-3"
    )
}

export { card as Card, cardHeader as CardHeader, cardTitle as CardTitle, cardContent as CardContent, cardFooter as CardFooter }
