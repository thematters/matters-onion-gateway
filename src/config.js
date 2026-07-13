const DEFAULT_IMAGE_HOSTS = ['assets.matters.news', 'imagedelivery.net']

const ipfsLocalGateway = process.env.IPFS_LOCAL_GATEWAY || ''
const ipfsFallbackGateway = process.env.IPFS_FALLBACK_GATEWAY || 'https://ipfs.io'

function hostnameOf(value) {
  try {
    return new URL(value).hostname
  } catch {
    return ''
  }
}

function parseAllowedImageHosts() {
  const fromEnv = (process.env.IMAGE_PROXY_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)

  const base = fromEnv.length ? fromEnv : DEFAULT_IMAGE_HOSTS

  // Images can also be served from the configured IPFS gateways, so allow them
  // implicitly without forcing the operator to repeat the host.
  const ipfsHosts = [ipfsLocalGateway, ipfsFallbackGateway]
    .map(hostnameOf)
    .filter(Boolean)

  return Array.from(new Set([...base, ...ipfsHosts]))
}

export const config = {
  port: Number(process.env.PORT || 3000),
  mattersGraphqlEndpoint:
    process.env.MATTERS_GRAPHQL_ENDPOINT ||
    'https://server.matters.news/graphql',
  ipfsLocalGateway,
  ipfsFallbackGateway,
  upstreamTimeoutMs: Number(process.env.UPSTREAM_TIMEOUT_MS || 8000),
  imageProxyMaxBytes: Number(process.env.IMAGE_PROXY_MAX_BYTES || 5_242_880),
  imageProxyAllowedHosts: parseAllowedImageHosts(),
  feedCacheTtlMs: Number(process.env.FEED_CACHE_TTL_MS || 45_000),
  maxUpstreamConcurrency: Number(process.env.MAX_UPSTREAM_CONCURRENCY || 6),
  // The service's own .onion hostname (e.g. abc...xyz.onion). When set and a
  // request arrives over clearnet, the app advertises the onion via Onion-Location.
  onionHostname: (process.env.ONION_HOSTNAME || '').trim().toLowerCase(),
  // Public source repository, and the deployed commit. The deploy pipeline sets
  // GIT_COMMIT so readers can confirm the running build matches public source —
  // "don't trust, verify". Empty in local dev, where the footer link is hidden.
  repoUrl: (process.env.REPO_URL || 'https://github.com/thematters/matters-onion-gateway').trim(),
  gitCommit: (process.env.GIT_COMMIT || '').trim(),
}
