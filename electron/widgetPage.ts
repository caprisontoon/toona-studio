// 방송 화면에 띄울 투네이션 위젯 페이지 주소.
// 스튜디오가 비슷하게 그리는 대신 크리에이터가 OBS에 넣던 것과 같은 페이지를 브라우저 소스로 열어,
// 알림 이미지·효과음·보이스(TTS)·영상이 계정 설정 그대로 나오게 한다.
// 주소의 해시는 비밀값이라 화면(렌더러)은 '계정 위젯'이라는 표시(account)만 보내고, 주소는 메인 프로세스에서 채워 엔진에 넘긴다.
import type { EngineSnapshot } from '../src/studio/engineSpec';
import type { WidgetKind } from '../src/studio/store';

/** 위젯 종류 → 투네이션 위젯 페이지 경로. 다른 위젯도 실제 페이지로 띄우려면 여기와 engine.ts ACCOUNT_PAGES에 더한다 */
const PAGE_PATH: Partial<Record<WidgetKind, string>> = {
  toonAlert: '/widget/alertbox/',
};

/** 표시된 소스에 주소를 채운다. 로그인 정보가 없으면 그대로 둔다 (스튜디오가 그린 위젯이 나간다) */
export function withWidgetPages(snap: EngineSnapshot, account: { host: string; hash: string } | null): EngineSnapshot {
  if (!account) return snap;
  return {
    ...snap,
    scenes: snap.scenes.map((sc) => ({
      ...sc,
      sources: sc.sources.map((src) => {
        const path = src.account ? PAGE_PATH[src.kind as WidgetKind] : undefined;
        return path ? { ...src, page: `${account.host}${path}${encodeURIComponent(account.hash)}` } : src;
      }),
    })),
  };
}
