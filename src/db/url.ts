// Docker Compose builds DATABASE_URL from POSTGRES_PASSWORD as it is. A generated password with
// '#', '@', '/', '?' or '%' then breaks the URL (a '#' starts a fragment and cuts the rest off), and
// the server could not connect (Discord, Dec 2026). The password is everything between the first ':'
// after the user and the LAST '@' before the host, so it can be percent-encoded safely here.
export function safeDatabaseUrl(url: string): string {
  const m = /^(postgres(?:ql)?:\/\/)([^:/@]+):(.*)@([^@/?#]+(?::\d+)?)(\/[^?#]*)?(\?.*)?$/s.exec(url)
  if (!m) return url
  const [, scheme, user, pass, host, path = '', query = ''] = m
  let raw = pass
  try {
    // an already encoded password stays as it is
    raw = decodeURIComponent(pass)
  } catch {}
  return `${scheme}${user}:${encodeURIComponent(raw)}@${host}${path}${query}`
}
