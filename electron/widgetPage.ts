// 방송 화면에 띄울 투네이션·치어 위젯 페이지 주소.
// 스튜디오가 비슷하게 그리는 대신 크리에이터가 OBS에 넣던 것과 같은 페이지를 브라우저 소스로 열어,
// 알림 이미지·효과음·보이스(TTS)·영상이 계정 설정 그대로 나오게 한다.
// 주소의 해시는 비밀값이라 화면(렌더러)은 '계정 위젯'이라는 표시(account)만 보내고, 주소는 메인 프로세스에서 채워 엔진에 넘긴다.
import type { EngineSnapshot, EngineSource } from '../src/studio/engineSpec';
import type { WidgetKind } from '../src/studio/store';
import { chearWidgetUrl, isChearKind, type ChearWidgetKind } from '../src/api/chear';

/** 위젯 종류 → 투네이션 위젯 페이지 경로 (크리에이터 페이지의 위젯 주소와 같음) */
const PAGE_PATH: Record<Exclude<WidgetKind, ChearWidgetKind>, string> = {
  toonAlert: '/widget/alertbox/',
  toonChat: '/widget/chatbox/',
  toonQr: '/widget/qrcode/',
  toonGoal: '/widget/donation_goal/',
  toonTotal: '/widget/accum/',
  toonRecent: '/widget/donation_ticker/',
  toonEvent: '/widget/eventbox/',
  toonMini: '/widget/mini_donation/',
  toonRank: '/widget/ranking/',
  toonWishlist: '/widget/wishlist/',
  toonVote: '/widget/voting/',
  toonQuest: '/widget/quest/',
  toonDrawing: '/widget/painting/',
  toonLuckybox: '/widget/luckybox/',
  toonPlay: '/widget/playbox/',
  toonGacha: '/widget/randomPicker/',
  toonWallpaper: '/widget/wallpaper/',
  // 크루는 주소가 둘이다: 리더보드(여기) · 123위(/new_widget/crewrank/)
  toonCrew: '/new_widget/crewleaderboard/',
};

interface Accounts {
  toona: { host: string; hash: string } | null;
  chear: { host: string; channelKey: string; alertKey: string } | null;
}

/** 표시된 소스에 주소를 채운다. 그 서비스에 로그인하지 않았으면 그대로 둔다 */
export function withWidgetPages(snap: EngineSnapshot, { toona, chear }: Accounts): EngineSnapshot {
  if (!toona && !chear) return snap;
  const pageOf = (src: EngineSource): string | null => {
    if (!src.account) return null;
    if (isChearKind(src.kind)) return chear && chearWidgetUrl(src.kind, chear, src.options);
    const path = PAGE_PATH[src.kind as keyof typeof PAGE_PATH];
    return toona && path ? `${toona.host}${path}${encodeURIComponent(toona.hash)}` : null;
  };
  return {
    ...snap,
    scenes: snap.scenes.map((sc) => ({
      ...sc,
      sources: sc.sources.map((src) => {
        const page = pageOf(src);
        return page ? { ...src, page } : src;
      }),
    })),
  };
}
