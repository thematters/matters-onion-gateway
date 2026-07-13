import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { config } from './config.js'
import { identifyArticleInput } from './identify.js'
import {
  findPublicArticleStub,
  getAuthorByUserName,
  getArticleByIdentifier,
  getChannelArticles,
  getHomeFeed,
  getTagArticles,
  pingUpstream,
  searchAuthors,
  searchArticles,
  searchTags,
} from './graphql.js'
import { getMessages, isDefaultLanguage, resolveLanguage } from './i18n.js'
import { buildRssFeed } from './feed.js'
import { fetchIpfsCid } from './ipfs.js'
import { isAllowedHost, isAllowedPort, assertPublicHost } from './net.js'
import { sanitizeArticleHtml } from './sanitize.js'
import { articleView, channelView, discoverView, errorView, homeView, leaveView, searchView, tagView, whyOnionView } from './views.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const publicDir = join(__dirname, '..', 'public')

const securityHeaders = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; frame-src 'none'; connect-src 'self'; form-action 'self'; base-uri 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

export async function handleRequest(request) {
  const response = await routeRequest(request)
  return addOnionLocation(request, response)
}

// When the gateway is reached over clearnet and its own onion hostname is known,
// advertise the onion address so Tor Browser can offer to switch to it. The
// header is omitted when the request already arrived over the onion service.
function addOnionLocation(request, response) {
  if (!config.onionHostname) {
    return response
  }

  const host = (request.headers.host || '').toLowerCase()
  if (host === config.onionHostname) {
    return response
  }

  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)
  return {
    ...response,
    headers: {
      ...response.headers,
      'onion-location': `http://${config.onionHostname}${url.pathname}${url.search}`,
    },
  }
}

async function routeRequest(request) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)
  const lang = resolveLanguage({ searchParams: url.searchParams, headers: request.headers })

  if (request.method !== 'GET') {
    return respond(errorView({ messageKey: 'methodNotAllowed', status: 405, lang }))
  }

  if (url.pathname === '/') {
    return handleHome(lang)
  }

  if (url.pathname === '/styles.css') {
    const css = await readFile(join(publicDir, 'styles.css'), 'utf8')
    return respond({
      status: 200,
      headers: { 'content-type': 'text/css; charset=utf-8' },
      body: css,
    })
  }

  if (url.pathname === '/images/onion-hero.jpg' || url.pathname === '/images/onion-hero-square.jpg') {
    const fileName = url.pathname.endsWith('onion-hero-square.jpg')
      ? 'onion-hero-square.jpg'
      : 'onion-hero.jpg'
    return respond({
      status: 200,
      headers: {
        'content-type': 'image/jpeg',
        'cache-control': 'public, max-age=86400',
      },
      body: await readFile(join(publicDir, 'images', fileName)),
    })
  }

  if (url.pathname === '/images/matters-wordmark.svg' || url.pathname === '/images/matters-mark-color.svg') {
    const fileName = url.pathname.endsWith('matters-mark-color.svg')
      ? 'matters-mark-color.svg'
      : 'matters-wordmark.svg'
    return respond({
      status: 200,
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'public, max-age=86400',
      },
      body: await readFile(join(publicDir, 'images', fileName), 'utf8'),
    })
  }

  if (url.pathname === '/healthz') {
    return handleHealth()
  }

  if (url.pathname === '/feed.xml') {
    return handleFeed(lang)
  }

  if (url.pathname === '/favicon.ico') {
    return redirect('/images/matters-mark-color.svg')
  }

  if (url.pathname === '/article') {
    return handleArticleLookup(url.searchParams.get('q') || '', lang)
  }

  if (url.pathname === '/discover') {
    return handleDiscover(url.searchParams.get('q') || '', lang)
  }

  if (url.pathname === '/why-onion') {
    return respond(whyOnionView({ lang }))
  }

  if (url.pathname === '/leave') {
    return handleLeave(url.searchParams.get('url') || '', lang)
  }

  const after = url.searchParams.get('after') || null

  if (url.pathname === '/search') {
    return handleSearch(url.searchParams.get('q') || '', lang, after)
  }

  if (url.pathname === '/author') {
    return handleAuthorSearch(url.searchParams.get('q') || '', lang)
  }

  const authorPathMatch = url.pathname.match(/^\/author\/([^/]+)$/)
  if (authorPathMatch) {
    return handleAuthor(decodeURIComponent(authorPathMatch[1]), lang, after)
  }

  const channelPathMatch = url.pathname.match(/^\/channel\/([^/]+)$/)
  if (channelPathMatch) {
    return handleChannel(channelPathMatch[1], lang, after)
  }

  const tagPathMatch = url.pathname.match(/^\/tag\/([^/]+)$/)
  if (tagPathMatch) {
    return handleTag(decodeURIComponent(tagPathMatch[1]), lang, after)
  }

  const articlePathMatch = url.pathname.match(/^\/article\/([^/]+)$/)
  if (articlePathMatch) {
    return handleArticleLookup(articlePathMatch[1], lang)
  }

  const ipfsMatch = url.pathname.match(/^\/ipfs\/([^/]+)$/)
  if (ipfsMatch) {
    return handleIpfs(ipfsMatch[1], lang)
  }

  if (url.pathname === '/proxy/image') {
    return handleImageProxy(url.searchParams.get('url') || '', lang)
  }

  return respond(errorView({ messageKey: 'notFound', status: 404, lang }))
}

async function handleHome(lang) {
  const feed = await getHomeFeed()
  return respond(homeView({ ...feed, lang }))
}

function handleLeave(rawUrl, lang) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    return respond(errorView({ messageKey: 'leaveInvalid', status: 400, lang }))
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return respond(errorView({ messageKey: 'leaveInvalid', status: 400, lang }))
  }

  return respond(leaveView({ url: parsed.toString(), lang }))
}

async function handleFeed(lang) {
  const feed = await getHomeFeed()
  const t = getMessages(lang)

  // Link to the onion article pages when the onion hostname is known so feed
  // readers stay within the gateway; otherwise fall back to canonical Matters.
  const base = config.onionHostname ? `http://${config.onionHostname}` : ''
  const homeUrl = base ? `${base}/` : 'https://matters.town'
  const articleUrl = (article) =>
    base
      ? `${base}/article/${encodeURIComponent(article.shortHash)}`
      : `https://matters.town/a/${article.shortHash}`

  const xml = buildRssFeed({
    title: t.siteName,
    description: t.intro,
    homeUrl,
    selfUrl: base ? `${base}/feed.xml` : '',
    articleUrl,
    articles: feed.articles || [],
  })

  return respond({
    status: 200,
    headers: { 'content-type': 'application/rss+xml; charset=utf-8' },
    body: xml,
  })
}

// The health probe result is cached briefly so that frequent or hostile polling
// of the public /healthz route cannot turn into upstream GraphQL load.
const HEALTH_CACHE_MS = 10_000
let healthCache = { at: 0, status: 200, body: '' }

async function handleHealth() {
  const now = Date.now()
  if (healthCache.body && now - healthCache.at < HEALTH_CACHE_MS) {
    return healthResponse(healthCache.status, healthCache.body)
  }

  const graphql = await pingUpstream()
  const ok = graphql.ok
  const body = JSON.stringify({ ok, checks: { graphql } })
  const status = ok ? 200 : 503

  healthCache = { at: now, status, body }
  return healthResponse(status, body)
}

function healthResponse(status, body) {
  return respond({
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body,
  })
}

async function handleSearch(query, lang, after = null) {
  const key = query.trim()

  if (!key) {
    const feed = await getHomeFeed()
    return respond(homeView({ ...feed, lang, searchErrorKey: 'enterSearch' }))
  }

  const result = await searchArticles(key, { after })
  const nextHref = result.pageInfo?.hasNextPage
    ? pageHref('/search', { q: key }, result.pageInfo.endCursor, lang)
    : ''
  return respond(searchView({ query: key, result, lang, nextHref }))
}

async function handleDiscover(query, lang) {
  const key = query.trim()

  if (!key) {
    const feed = await getHomeFeed()
    return respond(homeView({ ...feed, lang, searchErrorKey: 'enterSearch' }))
  }

  const identifier = identifyArticleInput(key)

  if (identifier.type === 'cid') {
    return redirect(withLang(`/ipfs/${encodeURIComponent(identifier.value)}`, lang))
  }

  // A pasted article URL or /a/ path is unambiguous: go straight to the article
  // page and let it report its own not-found state.
  if (identifier.via === 'url' && identifier.type === 'shortHash') {
    return redirect(withLang(`/article/${encodeURIComponent(identifier.value)}`, lang))
  }

  if (identifier.type === 'mediaHash') {
    return redirect(withLang(`/article?q=${encodeURIComponent(key)}`, lang))
  }

  // A bare token that merely looks like a short hash is ambiguous — user names
  // and keywords share the same character set. Only redirect when a readable
  // article really exists; otherwise fall through to the combined results page.
  if (identifier.type === 'shortHash') {
    const stub = await findPublicArticleStub(identifier.value)
    if (stub) {
      return redirect(withLang(`/article/${encodeURIComponent(identifier.value)}`, lang))
    }
  }

  // Show everything we find in one page, authors first. The direct user-name
  // lookup runs alongside the fuzzy searches because search misses some exact
  // user names; its hit is merged to the front of the author list.
  const [directAuthor, articleResult, authorResult, tagResult] = await Promise.all([
    lookupAuthorCandidate(key),
    searchArticles(key),
    searchAuthors(key),
    searchTags(key),
  ])

  return respond(discoverView({
    query: key,
    articleResult,
    authorResult: mergeDirectAuthor(directAuthor, authorResult),
    tagResult,
    lang,
  }))
}

// Matters user names are ASCII word characters; skip the direct lookup for keys
// that cannot possibly be a user name (spaces, CJK, punctuation). A leading "@"
// is tolerated since readers often paste handles that way.
async function lookupAuthorCandidate(key) {
  const candidate = key.replace(/^@/, '')
  if (!/^[a-z0-9_-]{2,40}$/i.test(candidate)) {
    return null
  }

  try {
    return await getAuthorByUserName(candidate)
  } catch {
    return null
  }
}

// Put the exact user-name hit first and drop its duplicate from the fuzzy results.
function mergeDirectAuthor(direct, result) {
  if (!direct?.userName) {
    return result
  }

  const rest = result.authors.filter(
    (author) => author.userName?.toLocaleLowerCase() !== direct.userName.toLocaleLowerCase()
  )

  return {
    ...result,
    totalCount: Math.max(result.totalCount || 0, rest.length + 1),
    authors: [direct, ...rest],
  }
}

async function handleAuthorSearch(query, lang) {
  const key = query.trim()

  if (!key) {
    const feed = await getHomeFeed()
    return respond(homeView({ ...feed, lang, authorErrorKey: 'enterAuthor' }))
  }

  const direct = await getAuthorByUserName(key)
  if (direct?.userName) {
    return redirect(withLang(`/author/${encodeURIComponent(direct.userName)}`, lang))
  }

  const result = await searchAuthors(key)
  const exact = findExactAuthor(result.authors, key)

  if (exact?.userName) {
    return redirect(withLang(`/author/${encodeURIComponent(exact.userName)}`, lang))
  }

  if (result.authors.length === 1 && result.authors[0].userName) {
    return redirect(withLang(`/author/${encodeURIComponent(result.authors[0].userName)}`, lang))
  }

  return respond(searchView({ query: key, authorResult: result, lang, mode: 'authors' }))
}

function findExactAuthor(authors, key) {
  const normalizedKey = key.toLocaleLowerCase()
  return authors.find((author) => (
    author.userName?.toLocaleLowerCase() === normalizedKey ||
    author.displayName?.toLocaleLowerCase() === normalizedKey
  ))
}

async function handleAuthor(userName, lang, after = null) {
  const author = await getAuthorByUserName(userName, { after })

  if (!author) {
    return respond(errorView({ messageKey: 'noSearchResults', status: 404, lang }))
  }

  const nextHref = author.pageInfo?.hasNextPage
    ? pageHref(`/author/${encodeURIComponent(userName)}`, {}, author.pageInfo.endCursor, lang)
    : ''
  return respond(searchView({ query: author.displayName || author.userName, author, lang, mode: 'author', nextHref }))
}

async function handleChannel(shortHash, lang, after = null) {
  const channel = await getChannelArticles(shortHash, { after })

  if (!channel) {
    return respond(errorView({ messageKey: 'channelNotFound', status: 404, lang }))
  }

  const nextHref = channel.pageInfo?.hasNextPage
    ? pageHref(`/channel/${encodeURIComponent(shortHash)}`, {}, channel.pageInfo.endCursor, lang)
    : ''
  return respond(channelView({ channel, lang, nextHref }))
}

async function handleTag(id, lang, after = null) {
  const tag = await getTagArticles(id, { after })

  if (!tag) {
    return respond(errorView({ messageKey: 'tagNotFound', status: 404, lang }))
  }

  const nextHref = tag.pageInfo?.hasNextPage
    ? pageHref(`/tag/${encodeURIComponent(id)}`, {}, tag.pageInfo.endCursor, lang)
    : ''
  return respond(tagView({ tag, lang, nextHref }))
}

async function handleArticleLookup(input, lang) {
  const identifier = identifyArticleInput(input)

  if (identifier.type === 'empty') {
    const feed = await getHomeFeed()
    return respond(homeView({ ...feed, lang, errorKey: 'enterArticle' }))
  }

  if (identifier.type === 'unknown') {
    return respond(homeView({ lang, value: input, error: 'Input format is not recognized.' }))
  }

  if (identifier.type === 'cid') {
    return redirect(withLang(`/ipfs/${encodeURIComponent(identifier.value)}`, lang))
  }

  const article = await getArticleByIdentifier(identifier)

  if (!article) {
    return respond(errorView({ messageKey: 'articleNotFound', status: 404, lang }))
  }

  if (article.state && article.state !== 'active') {
    return respond(errorView({ messageKey: 'articleNotActive', status: 403, lang }))
  }

  if (article.access?.type && article.access.type !== 'public') {
    return respond(errorView({ messageKey: 'articleNotPublic', status: 403, lang }))
  }

  // noindex articles are hidden entirely: do not reveal their existence even on
  // a direct hash lookup. Return the same not-found response as a missing article.
  if (article.noindex) {
    return respond(errorView({ messageKey: 'articleNotFound', status: 404, lang }))
  }

  const html = sanitizeArticleHtml(article.contents?.html || '')
  const comments = buildComments(article.comments)
  return respond(articleView({ article, html, comments, sourceInput: input, lang }))
}

// Flatten the comments connection into sanitized, read-only display objects.
// Only active comments are shown, with one level of active replies.
function buildComments(connection) {
  return (connection?.edges || [])
    .map((edge) => edge?.node)
    .filter((comment) => comment && comment.state === 'active')
    .map((comment) => ({
      id: comment.id,
      author: comment.author || {},
      createdAt: comment.createdAt,
      pinned: Boolean(comment.pinned),
      html: sanitizeArticleHtml(comment.content || ''),
      replies: (comment.comments?.edges || [])
        .map((edge) => edge?.node)
        .filter((reply) => reply && reply.state === 'active')
        .map((reply) => ({
          id: reply.id,
          author: reply.author || {},
          createdAt: reply.createdAt,
          html: sanitizeArticleHtml(reply.content || ''),
        })),
    }))
}

async function handleIpfs(cid, lang) {
  try {
    const upstream = await fetchIpfsCid(cid)
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream'

    return respond({
      status: upstream.status,
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=600',
      },
      body: Buffer.from(await upstream.arrayBuffer()),
    })
  } catch {
    return respond(errorView({ messageKey: 'ipfsUnavailable', status: 502, lang }))
  }
}

async function handleImageProxy(sourceUrl, lang) {
  if (!sourceUrl) {
    return respond(errorView({ message: 'Missing image URL', status: 400, lang }))
  }

  let parsed
  try {
    parsed = new URL(sourceUrl)
  } catch {
    return respond(errorView({ message: 'Invalid image URL', status: 400, lang }))
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return respond(errorView({ message: 'Unsupported image URL', status: 400, lang }))
  }

  // SSRF defenses: the proxy may only fetch images from known Matters/IPFS hosts,
  // on standard web ports, that resolve to public addresses. This prevents the
  // proxy from being steered at internal services or cloud metadata endpoints.
  if (!isAllowedHost(parsed.hostname, config.imageProxyAllowedHosts) || !isAllowedPort(parsed.port)) {
    return respond(errorView({ message: 'Image host is not allowed', status: 403, lang }))
  }

  try {
    await assertPublicHost(parsed.hostname)
  } catch {
    return respond(errorView({ message: 'Image host is not allowed', status: 403, lang }))
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.upstreamTimeoutMs)

  try {
    const upstream = await fetch(parsed, {
      headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*' },
      signal: controller.signal,
      redirect: 'error',
    })

    if (!upstream.ok) {
      return respond(errorView({ message: 'Image is unavailable', status: 502, lang }))
    }

    const contentType = upstream.headers.get('content-type') || ''
    if (!contentType.startsWith('image/')) {
      return respond(errorView({ message: 'Remote resource is not an image', status: 415, lang }))
    }

    // Do not trust content-length: stream the body and abort once the byte cap is
    // exceeded so a missing or lying header cannot make us buffer an oversized file.
    let body
    try {
      body = await readCapped(upstream.body, config.imageProxyMaxBytes)
    } catch {
      controller.abort()
      return respond(errorView({ message: 'Image is too large', status: 413, lang }))
    }

    return respond({
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=3600',
      },
      body,
    })
  } catch {
    return respond(errorView({ message: 'Image proxy failed', status: 502, lang }))
  } finally {
    clearTimeout(timeout)
  }
}

// Read a web ReadableStream into a Buffer, throwing once the byte limit is passed.
async function readCapped(stream, maxBytes) {
  if (!stream) {
    return Buffer.alloc(0)
  }

  const reader = stream.getReader()
  const chunks = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        throw new Error('Image exceeds byte limit')
      }
      chunks.push(value)
    }
  } finally {
    reader.cancel().catch(() => {})
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}

function withLang(path, lang) {
  if (isDefaultLanguage(lang)) {
    return path
  }

  const separator = path.includes('?') ? '&' : '?'
  return `${path}${separator}lang=${encodeURIComponent(lang)}`
}

// Build a same-page link that carries query params, the pagination cursor, and
// the active language. Used for link-based "load more" navigation (no client JS).
function pageHref(basePath, extraParams, after, lang) {
  const params = new URLSearchParams(extraParams)
  if (after) {
    params.set('after', after)
  }
  if (!isDefaultLanguage(lang)) {
    params.set('lang', lang)
  }
  const qs = params.toString()
  return qs ? `${basePath}?${qs}` : basePath
}

function redirect(location) {
  return respond({
    status: 302,
    headers: { location },
    body: '',
  })
}

function respond(response) {
  return {
    status: response.status || 200,
    headers: {
      ...securityHeaders,
      ...response.headers,
    },
    body: response.body || '',
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = createServer(async (req, res) => {
    try {
      const response = await handleRequest(req)
      res.writeHead(response.status, response.headers)
      res.end(response.body)
    } catch {
      const response = respond(errorView({ message: 'Internal server error', status: 500 }))
      res.writeHead(response.status, response.headers)
      res.end(response.body)
    }
  })

  server.listen(config.port, '127.0.0.1', () => {
    console.log(`Matters Onion Reader listening on http://127.0.0.1:${config.port}`)
  })
}
