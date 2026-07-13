import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')

// Static assets are read once at startup and kept in memory with a content hash.
// The hash serves two jobs: it is the ETag for conditional requests, and — for
// assets we reference from our own HTML — a cache-busting version tag so the URL
// changes whenever the bytes change. `versioned` assets can then use an immutable
// long cache without ever serving stale content after a deploy.
function loadStaticAsset(relativePath, contentType, { versioned = false } = {}) {
  const body = readFileSync(join(publicDir, relativePath))
  const hash = createHash('sha1').update(body).digest('base64url').slice(0, 24)
  return {
    body,
    contentType,
    etag: `"${hash}"`,
    version: hash.slice(0, 8),
    versioned,
  }
}

export const staticAssets = new Map([
  ['/styles.css', loadStaticAsset('styles.css', 'text/css; charset=utf-8', { versioned: true })],
  ['/images/matters-wordmark.svg', loadStaticAsset('images/matters-wordmark.svg', 'image/svg+xml; charset=utf-8')],
  ['/images/matters-mark-color.svg', loadStaticAsset('images/matters-mark-color.svg', 'image/svg+xml; charset=utf-8')],
  ['/images/onion-hero-square.jpg', loadStaticAsset('images/onion-hero-square.jpg', 'image/jpeg')],
  ['/images/onion-hero.jpg', loadStaticAsset('images/onion-hero.jpg', 'image/jpeg')],
])

// The app-relative URL for a static asset, with a cache-busting `?v=` query for
// versioned assets so an immutable long cache is safe. Unknown paths pass through.
export function assetUrl(pathname) {
  const asset = staticAssets.get(pathname)
  return asset?.versioned ? `${pathname}?v=${asset.version}` : pathname
}
