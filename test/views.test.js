import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { discoverView } from '../src/views.js'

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
