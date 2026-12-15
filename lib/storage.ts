import path from "node:path"

/** Where server-made files (heatmap page screenshots) live, and the URL prefix they are served under. */
export const STORAGE_ROOT = path.resolve(process.env.LOCAL_STORAGE_DIR || path.join(process.cwd(), "public", "uploads"))
export const PUBLIC_URL_PREFIX = "/uploads"
