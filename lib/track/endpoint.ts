/**
 * Where the browser tracker sends its data. Empty (the default) means the same origin: either the tracker runs on
 * a page served by this app, or the site proxies /api/t to it (the recommended, ad-blocker-friendly setup).
 * The standalone script (public/trk/trk.js) sets it to its own origin when it is loaded from another host.
 */
let base = ""

export const setEndpoint = (url: string): void => {
  base = url.replace(/\/+$/, "")
}

export const endpoint = (path: string): string => `${base}${path}`

/** True when data goes to another origin: the server-set visitor cookie is not available then. */
export const isCrossOrigin = (): boolean => base !== "" && typeof location !== "undefined" && !base.startsWith(location.origin)
