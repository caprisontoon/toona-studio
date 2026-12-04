// 영상 후원 미리보기: 유튜브 주소에서 영상 ID와 시작 시각을 꺼내 앱 안 플레이어(embed) 주소를 만든다.

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1) || null;
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) return null;
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const m = /^\/(embed|shorts|live)\/([^/?#]+)/.exec(u.pathname);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

/** 주소의 t=90 / t=1m30s / start=90 → 초 */
function startFrom(url: string): number | undefined {
  try {
    const u = new URL(url);
    const t = u.searchParams.get('t') ?? u.searchParams.get('start');
    if (!t) return undefined;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : undefined;
  } catch {
    return undefined;
  }
}

/** 유튜브면 자동 재생 embed 주소, 아니면 null (외부 브라우저로 연다) */
export function embedUrl(v: { url: string; start?: number; end?: number }): string | null {
  const id = youtubeId(v.url);
  if (!id) return null;
  const start = v.start ?? startFrom(v.url);
  const q = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1' });
  if (start) q.set('start', String(Math.floor(start)));
  if (v.end && v.end > (start ?? 0)) q.set('end', String(Math.floor(v.end)));
  return `https://www.youtube.com/embed/${encodeURIComponent(id)}?${q}`;
}
