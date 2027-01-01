import { renderPreviewCanvas } from "../settings/preview-canvas"
import { mountPasskeys, mountSignIn } from "./inline-preview"

function fitPasskeyCanvas(host: HTMLElement) {
  host.style.fontFamily = '"Inter Variable", sans-serif'
  const canvas = host.parentElement
  canvas?.classList.remove("p-6")
  canvas?.classList.add("p-4", "sm:p-10", "dark:bg-black")
}

export function renderSignIn() {
  return renderPreviewCanvas((host) => {
    fitPasskeyCanvas(host)
    return mountSignIn(host)
  })
}

export function renderPasskeys() {
  return renderPreviewCanvas((host) => {
    fitPasskeyCanvas(host)
    return mountPasskeys(host)
  })
}
