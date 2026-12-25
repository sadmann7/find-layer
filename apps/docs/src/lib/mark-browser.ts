/** Runs inline before the first paint, so it can't use anything outside itself. */
export function markBrowser() {
  const { platform, userAgent, maxTouchPoints } = navigator
  const { dataset } = document.documentElement
  if (/Mac|iPhone|iPad/.test(platform)) dataset.modKey = "cmd"
  if (!("onbeforematch" in HTMLElement.prototype)) dataset.untilFound = "false"
  const touchBrowser = getTouchBrowser()
  if (touchBrowser) dataset.touchBrowser = touchBrowser

  function getTouchBrowser() {
    const isIOS =
      /iPhone|iPad|iPod/.test(userAgent) ||
      (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
    if (isIOS) {
      if (/CriOS\//.test(userAgent)) return "ios-chrome"
      if (/FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|Ddg\//.test(userAgent)) return
      if (/Version\//.test(userAgent) && /Safari\//.test(userAgent))
        return "ios-safari"
      return
    }
    if (!/Android/.test(userAgent)) return
    if (/Firefox\//.test(userAgent)) return "android-firefox"
    if (
      /Chrome\//.test(userAgent) &&
      !/EdgA\/|OPR\/|SamsungBrowser\/|; wv\)/.test(userAgent)
    )
      return "android-chrome"
  }
}
