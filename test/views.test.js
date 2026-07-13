import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { articleView, discoverView, searchView } from '../src/views.js'

const author = {
  id: 'u1',
  userName: 'mashbean',
  displayName: '豆泥',
  avatar: '',
  description: '',
  articles: [],
}

const article = {
  id: 'a1',
  title: 'Some article',
  shortHash: 'myd3z7p8w29f',
  summary: '',
  createdAt: '2026-01-01T00:00:00Z',
  author: { userName: 'mashbean', displayName: '豆泥' },
}

describe('discoverView', () => {
  it('renders matching authors before article results', () => {
    const { body } = discoverView({
      query: 'mashbean',
      articleResult: { totalCount: 1, articles: [article] },
      authorResult: { totalCount: 1, authors: [author] },
      tagResult: { totalCount: 0, tags: [] },
    })

    const authorIndex = body.indexOf('author-list')
    const articleIndex = body.indexOf('article-list')

    assert.ok(authorIndex > -1, 'author section is rendered')
    assert.ok(articleIndex > -1, 'article section is rendered')
    assert.ok(authorIndex < articleIndex, 'authors appear before articles')
  })

  it('still renders the article section when no author matches', () => {
    const { body } = discoverView({
      query: 'solarpunk',
      articleResult: { totalCount: 1, articles: [article] },
      authorResult: { totalCount: 0, authors: [] },
      tagResult: { totalCount: 0, tags: [] },
    })

    assert.ok(!body.includes('author-list'))
    assert.ok(body.includes('article-list'))
  })
})

describe('author page', () => {
  it('links to the author RSS feed and advertises it in <head>', () => {
    const { body } = searchView({
      query: '豆泥',
      author: { ...author, articles: [article] },
      mode: 'author',
    })

    assert.ok(body.includes('href="/author/mashbean/feed.xml"'), 'visible subscribe link')
    assert.match(body, /rel="alternate"[^>]*\/author\/mashbean\/feed\.xml/, 'head alternate link')
  })
})

describe('article page', () => {
  it('offers a Markdown download link', () => {
    const { body } = articleView({
      article: { ...article, tags: [], state: 'active' },
      html: '<p>hi</p>',
      comments: [],
      sourceInput: 'myd3z7p8w29f',
    })

    assert.ok(body.includes('href="/article/myd3z7p8w29f/markdown"'))
  })
})

describe('site footer', () => {
  it('links to public source on every page', () => {
    const { body } = discoverView({
      query: 'x',
      articleResult: { totalCount: 0, articles: [] },
      authorResult: { totalCount: 0, authors: [] },
      tagResult: { totalCount: 0, tags: [] },
    })

    assert.ok(body.includes('site-footer'))
    assert.ok(body.includes('github.com%2Fthematters%2Fmatters-onion-gateway'))
  })
})
