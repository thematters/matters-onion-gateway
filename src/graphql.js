import { config } from './config.js'
import { createTtlCache } from './cache.js'
import { createSemaphore } from './semaphore.js'

// Global limits, by design: all Tor traffic arrives from the local Tor daemon, so
// these protect the single instance and the Matters backend rather than any one IP.
const upstreamSemaphore = createSemaphore(config.maxUpstreamConcurrency)
const feedCache = createTtlCache()

const ARTICLE_LIST_FIELDS = `
  id
  title
  shortHash
  summary
  createdAt
  revisedAt
  state
  noindex
  author {
    id
    userName
    displayName
  }
  access {
    type
  }
`

const ARTICLE_FIELDS = `
  id
  title
  shortHash
  dataHash
  mediaHash
  state
  summary
  createdAt
  revisedAt
  language
  license
  noindex
  author {
    id
    userName
    displayName
  }
  tags {
    id
    content
  }
  access {
    type
  }
  contents {
    html
  }
  relatedArticles(input: { first: 6 }) {
    edges {
      node {
        ${ARTICLE_LIST_FIELDS}
      }
    }
  }
  revisionCount
  versions(input: { first: 10 }) {
    totalCount
    edges {
      node {
        id
        dataHash
        mediaHash
        title
        createdAt
        description
      }
    }
  }
  commentCount
  comments(input: { first: 20, sort: newest, filter: { parentComment: null, state: active } }) {
    totalCount
    edges {
      node {
        id
        state
        createdAt
        pinned
        author {
          userName
          displayName
          avatar
        }
        content
        comments(input: { first: 5 }) {
          edges {
            node {
              id
              state
              createdAt
              author {
                userName
                displayName
                avatar
              }
              content
            }
          }
        }
      }
    }
  }
`

const AUTHOR_FIELDS = `
  id
  userName
  displayName
  avatar
  info {
    description
    profileCover
    ipnsKey
  }
`

const ARTICLE_BY_SHORT_HASH = `
  query ArticleByShortHash($shortHash: String) {
    article(input: { shortHash: $shortHash }) {
      ${ARTICLE_FIELDS}
    }
  }
`

// Markdown is fetched on demand (download only) via this dedicated query so the
// heavier field never rides along on the normal article render.
const ARTICLE_MARKDOWN_BY_SHORT_HASH = `
  query ArticleMarkdownByShortHash($shortHash: String) {
    article(input: { shortHash: $shortHash }) {
      id
      title
      shortHash
      dataHash
      mediaHash
      state
      noindex
      access {
        type
      }
      author {
        userName
        displayName
      }
      contents {
        markdown
      }
    }
  }
`

const ARTICLE_STUB_BY_SHORT_HASH = `
  query ArticleStubByShortHash($shortHash: String) {
    article(input: { shortHash: $shortHash }) {
      id
      shortHash
      state
      noindex
      access {
        type
      }
    }
  }
`

const ARTICLE_BY_MEDIA_HASH = `
  query ArticleByMediaHash($mediaHash: String) {
    article(input: { mediaHash: $mediaHash }) {
      ${ARTICLE_FIELDS}
    }
  }
`

const SEARCH_ARTICLES = `
  query SearchArticles($key: String!, $after: String) {
    search(input: { key: $key, type: Article, first: 20, after: $after, record: false }) {
      totalCount
      pageInfo {
        endCursor
        hasNextPage
      }
      edges {
        node {
          __typename
          ... on Article {
            ${ARTICLE_LIST_FIELDS}
          }
        }
      }
    }
  }
`

const ACTIVE_CHANNELS_WITH_ARTICLES = `
  query ActiveChannelsWithArticles($first: Int) {
    channels {
      id
      shortHash
      navbarTitle
      ... on TopicChannel {
        articles(input: { first: $first }) {
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
      ... on CurationChannel {
        articles(input: { first: $first }) {
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
      ... on WritingChallenge {
        campaignArticles: articles(input: { first: $first }) {
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
    }
  }
`

const CHANNEL_ARTICLES = `
  query ChannelArticles($shortHash: String!, $first: Int, $after: String) {
    channel(input: { shortHash: $shortHash }) {
      id
      shortHash
      navbarTitle
      ... on TopicChannel {
        articles(input: { first: $first, after: $after }) {
          pageInfo {
            endCursor
            hasNextPage
          }
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
      ... on CurationChannel {
        articles(input: { first: $first, after: $after }) {
          pageInfo {
            endCursor
            hasNextPage
          }
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
      ... on WritingChallenge {
        campaignArticles: articles(input: { first: $first, after: $after }) {
          pageInfo {
            endCursor
            hasNextPage
          }
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
    }
  }
`

const AUTHOR_BY_USERNAME = `
  query AuthorByUserName($userName: String!, $after: String) {
    user(input: { userName: $userName, userNameCaseIgnore: true }) {
      ${AUTHOR_FIELDS}
      articles(input: { first: 24, after: $after }) {
        pageInfo {
          endCursor
          hasNextPage
        }
        edges {
          node {
            ${ARTICLE_LIST_FIELDS}
          }
        }
      }
    }
  }
`

const SEARCH_TAGS = `
  query SearchTags($key: String!) {
    search(input: { key: $key, type: Tag, first: 10, record: false }) {
      totalCount
      edges {
        node {
          __typename
          ... on Tag {
            id
            content
            numArticles
          }
        }
      }
    }
  }
`

const SEARCH_AUTHORS = `
  query SearchAuthors($key: String!) {
    search(input: { key: $key, type: User, first: 10, record: false }) {
      totalCount
      edges {
        node {
          __typename
          ... on User {
            ${AUTHOR_FIELDS}
          }
        }
      }
    }
  }
`

const TAG_ARTICLES = `
  query TagArticles($id: ID!, $after: String) {
    node(input: { id: $id }) {
      __typename
      ... on Tag {
        id
        content
        numArticles
        articles(input: { first: 24, after: $after }) {
          totalCount
          pageInfo {
            endCursor
            hasNextPage
          }
          edges {
            node {
              ${ARTICLE_LIST_FIELDS}
            }
          }
        }
      }
    }
  }
`

export function queryMatters(query, variables = {}) {
  // Bound concurrent upstream requests; the timeout starts only after a slot is
  // acquired so queued requests are not penalized for waiting.
  return upstreamSemaphore.run(() => runQuery(query, variables))
}

async function runQuery(query, variables) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.upstreamTimeoutMs)

  try {
    const response = await fetch(config.mattersGraphqlEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    })

    const payload = await response.json().catch(() => null)

    if (!response.ok) {
      throw new Error(`Matters GraphQL returned HTTP ${response.status}`)
    }

    if (!payload || payload.errors?.length) {
      const message = payload?.errors?.[0]?.message || 'Unknown GraphQL error'
      throw new Error(message)
    }

    return payload.data
  } finally {
    clearTimeout(timeout)
  }
}

// Lightweight upstream reachability probe for the health check. Uses a trivial
// query so it adds negligible load and returns no user or secret data.
export async function pingUpstream() {
  const started = Date.now()
  try {
    await queryMatters('{ __typename }')
    return { ok: true, latencyMs: Date.now() - started }
  } catch {
    return { ok: false, latencyMs: Date.now() - started }
  }
}

// Cheap existence probe used by /discover: a bare token that merely looks like a
// short hash is only treated as an article when a readable public article really
// answers to it. Errors are treated as "not an article" so lookup failures fall
// through to the combined search instead of dead-ending the reader.
export async function findPublicArticleStub(shortHash) {
  try {
    const data = await queryMatters(ARTICLE_STUB_BY_SHORT_HASH, { shortHash })
    const [article] = filterPublicArticles([data.article].filter(Boolean))
    return article || null
  } catch {
    return null
  }
}

// Fetch an article's Markdown for download. Returns null unless the article is a
// readable public article, mirroring the visibility rules of the reading page so
// download cannot expose non-public content.
export async function getArticleMarkdown(shortHash) {
  const data = await queryMatters(ARTICLE_MARKDOWN_BY_SHORT_HASH, { shortHash })
  const article = data.article
  if (!article) {
    return null
  }

  const [visible] = filterPublicArticles([article])
  return visible || null
}

export async function getArticleByIdentifier(identifier) {
  if (identifier.type === 'shortHash') {
    const data = await queryMatters(ARTICLE_BY_SHORT_HASH, {
      shortHash: identifier.value,
    })
    return data.article
  }

  if (identifier.type === 'mediaHash') {
    const data = await queryMatters(ARTICLE_BY_MEDIA_HASH, {
      mediaHash: identifier.value,
    })
    return data.article
  }

  return null
}

export async function searchArticles(key, { after = null } = {}) {
  // Search page size is fixed at 20: the upstream `first` arg uses a constrained
  // scalar that cannot be bound to a plain Int variable, so it is inlined above.
  const data = await queryMatters(SEARCH_ARTICLES, {
    key,
    after,
  })

  return {
    totalCount: data.search?.totalCount || 0,
    pageInfo: extractPageInfo(data.search),
    articles: filterPublicArticles(
      (data.search?.edges || [])
        .map((edge) => edge?.node)
        .filter((node) => node?.__typename === 'Article')
    ),
  }
}

export function getHomeFeed({ firstPerChannel = 6, limit = 24 } = {}) {
  return feedCache.get(`home:${firstPerChannel}:${limit}`, config.feedCacheTtlMs, () =>
    loadHomeFeed({ firstPerChannel, limit })
  )
}

async function loadHomeFeed({ firstPerChannel, limit }) {
  const data = await queryMatters(ACTIVE_CHANNELS_WITH_ARTICLES, {
    first: firstPerChannel,
  })

  const channels = (data.channels || []).map(normalizeChannel).filter(Boolean)
  const articles = uniqueArticles(
    channels.flatMap((channel) =>
      channel.articles.map((article) => ({
        ...article,
        channel: {
          shortHash: channel.shortHash,
          title: channel.title,
        },
      }))
    )
  )
    .sort(sortNewestFirst)
    .slice(0, limit)

  return { channels, articles }
}

export function getChannelArticles(shortHash, { first = 24, after = null } = {}) {
  return feedCache.get(`channel:${shortHash}:${first}:${after || ''}`, config.feedCacheTtlMs, () =>
    loadChannelArticles(shortHash, { first, after })
  )
}

async function loadChannelArticles(shortHash, { first, after }) {
  const data = await queryMatters(CHANNEL_ARTICLES, {
    shortHash,
    first,
    after,
  })

  return normalizeChannel(data.channel)
}

export async function getAuthorByUserName(userName, { after = null } = {}) {
  // Author article page size is fixed at 24: the upstream `first` arg uses a
  // constrained scalar that cannot be bound to a plain Int variable.
  const data = await queryMatters(AUTHOR_BY_USERNAME, {
    userName,
    after,
  })

  return normalizeAuthor(data.user)
}

export async function getTagArticles(id, { after = null } = {}) {
  // Tag article page size is fixed at 24: the upstream `first` arg uses a
  // constrained scalar that cannot be bound to a plain Int variable.
  let data
  try {
    data = await queryMatters(TAG_ARTICLES, { id, after })
  } catch {
    // A malformed or unknown global id makes the node lookup fail upstream;
    // treat that as a missing tag rather than a server error.
    return null
  }

  const tag = data.node
  if (!tag || tag.__typename !== 'Tag') {
    return null
  }

  return {
    id: tag.id,
    content: tag.content,
    numArticles: tag.numArticles || 0,
    pageInfo: extractPageInfo(tag.articles),
    articles: filterPublicArticles(
      (tag.articles?.edges || []).map((edge) => edge?.node).filter(Boolean)
    ),
  }
}

export async function searchTags(key) {
  const data = await queryMatters(SEARCH_TAGS, { key })

  return {
    totalCount: data.search?.totalCount || 0,
    tags: (data.search?.edges || [])
      .map((edge) => edge?.node)
      .filter((node) => node?.__typename === 'Tag' && node.content)
      .map((node) => ({
        id: node.id,
        content: node.content,
        numArticles: node.numArticles || 0,
      })),
  }
}

export async function searchAuthors(key) {
  const data = await queryMatters(SEARCH_AUTHORS, {
    key,
  })

  return {
    totalCount: data.search?.totalCount || 0,
    authors: (data.search?.edges || [])
      .map((edge) => edge?.node)
      .filter((node) => node?.__typename === 'User')
      .map(normalizeAuthor)
      .filter(Boolean),
  }
}

function normalizeChannel(channel) {
  if (!channel) {
    return null
  }

  // WritingChallenge channels expose their articles under an aliased key because
  // their edge type differs from the other channel types' edge type.
  const articlesConnection = channel.articles || channel.campaignArticles

  return {
    id: channel.id,
    shortHash: channel.shortHash,
    title: channel.navbarTitle,
    pageInfo: extractPageInfo(articlesConnection),
    articles: filterPublicArticles(
      (articlesConnection?.edges || []).map((edge) => edge?.node).filter(Boolean)
    ),
  }
}

function normalizeAuthor(user) {
  if (!user) {
    return null
  }

  return {
    id: user.id,
    userName: user.userName,
    displayName: user.displayName,
    avatar: user.avatar,
    description: user.info?.description || '',
    profileCover: user.info?.profileCover || '',
    ipnsKey: user.info?.ipnsKey || '',
    pageInfo: extractPageInfo(user.articles),
    articles: filterPublicArticles(
      (user.articles?.edges || []).map((edge) => edge?.node).filter(Boolean)
    ),
  }
}

// Normalize a GraphQL connection's pageInfo to the subset the views need.
function extractPageInfo(connection) {
  return {
    endCursor: connection?.pageInfo?.endCursor || null,
    hasNextPage: Boolean(connection?.pageInfo?.hasNextPage),
  }
}

function filterPublicArticles(articles) {
  return articles.filter((article) => {
    if (!article) {
      return false
    }

    if (article.state && article.state !== 'active') {
      return false
    }

    if (article.access?.type && article.access.type !== 'public') {
      return false
    }

    // noindex articles are hidden entirely from every discovery surface.
    if (article.noindex) {
      return false
    }

    return true
  })
}

function uniqueArticles(articles) {
  const seen = new Set()
  const result = []

  for (const article of articles) {
    const key = article.shortHash || article.id
    if (!key || seen.has(key)) {
      continue
    }

    seen.add(key)
    result.push(article)
  }

  return result
}

function sortNewestFirst(left, right) {
  return dateValue(right.createdAt) - dateValue(left.createdAt)
}

function dateValue(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 0 : date.getTime()
}
