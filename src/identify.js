const CID_PATTERN =
  /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|bafy[a-z2-7]{50,}|bafk[a-z2-7]{50,}|zdpu[1-9A-HJ-NP-Za-km-z]{45,})$/

const SHORT_HASH_PATTERN = /^[a-z0-9]{8,32}$/i

// `via` records how confident the classification is. 'url' means the value was
// extracted from a pasted URL or /a/ path, so the user's intent is unambiguous.
// 'raw' means the bare input merely matches a hash-shaped pattern — user names
// and short keywords share the same character set, so callers should verify a
// 'raw' short hash actually exists before treating it as an article.
export function identifyArticleInput(rawInput) {
  const input = String(rawInput || '').trim()

  if (!input) {
    return { type: 'empty', value: '', via: 'raw' }
  }

  const withoutFragment = input.split('#')[0]

  try {
    const url = new URL(withoutFragment)
    const path = url.pathname.replace(/\/+$/, '')
    const articleMatch = path.match(/\/a\/([^/?]+)$/)

    if (articleMatch?.[1]) {
      return { type: 'shortHash', value: articleMatch[1], via: 'url' }
    }

    const legacyHash = path.match(/(?:-|\/)(bafy[a-z2-7]{50,}|zdpu[1-9A-HJ-NP-Za-km-z]{45,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/)
    if (legacyHash?.[1]) {
      return { type: 'mediaHash', value: legacyHash[1], via: 'url' }
    }
  } catch {
    // Not a URL. Continue with raw hash detection.
  }

  const slashShortHash = input.match(/^\/?a\/([^/?#]+)$/)
  if (slashShortHash?.[1]) {
    return { type: 'shortHash', value: slashShortHash[1], via: 'url' }
  }

  if (CID_PATTERN.test(input)) {
    return { type: 'cid', value: input, via: 'raw' }
  }

  if (SHORT_HASH_PATTERN.test(input)) {
    return { type: 'shortHash', value: input, via: 'raw' }
  }

  return { type: 'unknown', value: input, via: 'raw' }
}
