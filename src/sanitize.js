import sanitizeHtml from 'sanitize-html'

const allowedTags = [
  'a',
  'blockquote',
  'br',
  'code',
  'del',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]

export function sanitizeArticleHtml(html = '') {
  return sanitizeHtml(html, {
    allowedTags,
    allowedAttributes: {
      a: ['href', 'title', 'rel', 'target'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      code: ['class'],
      pre: ['class'],
      span: ['class'],
      p: ['class'],
      br: ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: 'a',
        attribs: {
          href: toSafeLinkHref(attribs.href || ''),
          rel: 'noreferrer noopener',
        },
      }),
      img: (_tagName, attribs) => {
        const src = attribs.src || ''
        return {
          tagName: 'img',
          attribs: {
            src: src ? `/proxy/image?url=${encodeURIComponent(src)}` : '',
            alt: attribs.alt || '',
            loading: 'lazy',
            decoding: 'async',
          },
        }
      },
    },
  })
}

// Matters' own hosts. Links back to these are rewritten to the gateway's own
// pages so readers stay inside the onion service instead of being pushed to the
// clearnet for content the gateway can serve itself.
const MATTERS_HOSTS = new Set(['matters.town', 'www.matters.town'])

// Route absolute clearnet links through the interstitial warning page so a reader
// is never sent to the clearnet without an explicit, informed click. Links back
// to Matters are internalized, .onion links stay on Tor, relative and in-page
// links are kept as-is, and mailto is preserved since it makes no web request.
export function toSafeLinkHref(href) {
  if (!href) {
    return '#'
  }

  let parsed
  try {
    parsed = new URL(href)
  } catch {
    return href
  }

  if (parsed.protocol === 'mailto:') {
    return href
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '#'
  }

  const hostname = parsed.hostname.toLowerCase()

  // Keep readers on the gateway for links that point back into Matters.
  if (MATTERS_HOSTS.has(hostname)) {
    const internal = mattersPathToInternalPath(parsed.pathname)
    if (internal) {
      return internal
    }
  }

  // Onion destinations already stay on Tor; no clearnet warning is warranted.
  if (hostname === 'onion' || hostname.endsWith('.onion')) {
    return parsed.toString()
  }

  return `/leave?url=${encodeURIComponent(parsed.toString())}`
}

// Map a Matters URL path to the gateway's equivalent internal path. Only article
// and author paths are internalized; anything else falls back to the interstitial.
function mattersPathToInternalPath(pathname) {
  const path = pathname.replace(/\/+$/, '')

  const article = path.match(/^\/a\/([^/]+)$/)
  if (article) {
    return `/article/${encodeURIComponent(decodeURIComponent(article[1]))}`
  }

  const author = path.match(/^\/@([^/]+)$/)
  if (author) {
    return `/author/${encodeURIComponent(decodeURIComponent(author[1]))}`
  }

  return null
}
