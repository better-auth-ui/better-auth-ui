import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState
} from "react"
import { Image, type ImageStyle } from "react-native"
import { cn } from "../lib/cn"
import { useThemeColors } from "../lib/theme-colors"
import { tw } from "../lib/tw"
import { Box, Txt } from "./styled"

export type AvatarSize = "sm" | "md" | "lg"

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-12 w-12"
}

type AvatarContextValue = {
  loaded: boolean
  setLoaded: (loaded: boolean) => void
}

const AvatarContext = createContext<AvatarContextValue | null>(null)

export type AvatarProps = {
  size?: AvatarSize | undefined
  className?: string | undefined
  children?: ReactNode | undefined
}

function AvatarBase({ size = "sm", className, children }: AvatarProps) {
  const [loaded, setLoaded] = useState(false)
  const context = useMemo(() => ({ loaded, setLoaded }), [loaded])

  return (
    <AvatarContext.Provider value={context}>
      <Box
        className={cn(
          "items-center justify-center overflow-hidden rounded-full bg-surface-secondary",
          SIZE_CLASS[size],
          className
        )}
      >
        {children}
      </Box>
    </AvatarContext.Provider>
  )
}

function AvatarImage({
  src,
  alt
}: {
  src?: string | undefined
  alt?: string | undefined
}) {
  const context = useContext(AvatarContext)
  const colors = useThemeColors()
  if (!src) return null

  return (
    <Image
      accessibilityLabel={alt}
      source={{ uri: src }}
      onLoad={() => context?.setLoaded(true)}
      onError={() => context?.setLoaded(false)}
      resizeMode="cover"
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tw resolves classes to a generic style object; these classes only set image styles
      style={tw("absolute inset-0 h-full w-full", colors) as ImageStyle}
    />
  )
}

function AvatarFallback({
  className,
  children
}: {
  /** Accepted for parity; the image simply overlays the fallback when loaded. */
  delayMs?: number | undefined
  className?: string | undefined
  children?: ReactNode | undefined
}) {
  return (
    <Box className={cn("items-center justify-center", className)}>
      {typeof children === "string" ? (
        <Txt className="text-sm font-medium text-foreground">{children}</Txt>
      ) : (
        children
      )}
    </Box>
  )
}

/**
 * Rounded avatar with an image that overlays an initials/icon fallback.
 * `Avatar.Fallback` renders underneath; `Avatar.Image` covers it once loaded.
 */
export const Avatar = Object.assign(AvatarBase, {
  Image: AvatarImage,
  Fallback: AvatarFallback
})
