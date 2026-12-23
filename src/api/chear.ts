// 치어(CHEAR) 연동에서 메인 프로세스와 화면이 같이 쓰는 것: 주소, 서버 답 읽기, 위젯 주소 만들기. 순수 함수만 둔다.
// 요청을 보내고 비밀값(토큰·스트림 키·알림창 키)을 쥐고 있는 곳은 electron/chear.ts 하나다.
// 주소는 2026-12-23 개발 서버 기록에서 치어 스튜디오 화면이 쓰는 것을 그대로 옮겼다 (docs/server/치어연동.md).

/** 개발과 운영은 계정·채널이 따로인 다른 서버다. 운영으로 옮길 때 이 값만 바꾼다 */
export const CHEAR_HOST = 'https://dev.chear.live';

export const CHEAR_PATHS = {
  /** 로그인하면 여기로 온다. 로그인 전이면 로그인 버튼이 보인다 */
  studio: '/studio',
  refresh: '/api/auth/refresh',
  logout: '/api/auth/logout',
  me: '/api/auth/me',
  ingest: '/api/studio/ingest',
  alertSetting: '/api/studio/alert/setting',
  embedSettings: '/api/studio/embed-settings',
} as const;

/** 치어가 권하는 송출 화질 (치어 스튜디오 'OBS 권장 설정'과 같은 값) */
export interface ChearQuality {
  width: number;
  height: number;
  fps: number;
  kbps: number;
}

/** 화면에 보여 줄 연결 상태. 토큰·키·송출 주소는 넣지 않는다 */
export interface ChearInfo {
  /** off 연결 전 / checking 확인 중 / ready 연결됨 / error 서버에 닿지 않음(로그인은 남아 있음) */
  state: 'off' | 'checking' | 'ready' | 'error';
  nickname?: string;
  handle?: string;
  /** 송출할 수 없으면 그 이유, 할 수 있으면 null */
  streamProblem: string | null;
  quality: ChearQuality | null;
  /** 치어 스튜디오에서 외부 위젯을 꺼 두었으면 채팅창이 비어 보인다 */
  chatOff: boolean;
  /** 후원 알림창을 띄울 수 있음 */
  alertReady: boolean;
  error?: string;
}

export const CHEAR_OFF: ChearInfo = { state: 'off', streamProblem: null, quality: null, chatOff: false, alertReady: false };

export type ChearResult = { ok: true } | { ok: false; error: string };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

export const readAccessToken = (body: unknown) => str(obj(body).accessToken);

export function readMe(body: unknown) {
  const b = obj(body);
  return { nickname: str(b.nickname), handle: str(b.handle), channelId: str(b.channelId), channelKey: str(b.channelKey) };
}

/** 송출 정보: 보낼 수 있으면 서버 주소와 스트림 키, 아니면 이유 */
export function readIngest(body: unknown): { server: string; key: string; quality: ChearQuality | null; problem: string | null } {
  const b = obj(body);
  const server = str(b.serverUrl);
  const key = str(b.streamKey);
  const stages = obj(b.quality).currentStages;
  const top = obj(Array.isArray(stages) ? stages[0] : null);
  const q = { width: num(top.width), height: num(top.height), fps: num(top.fps), kbps: num(top.videoBitrateKbps) };
  const quality = q.width && q.height && q.fps && q.kbps ? q : null;
  const problem =
    b.status === 'SUSPENDED'
      ? '치어 방송이 정지된 계정이에요. 치어 스튜디오에서 확인해 주세요.'
      : b.status === 'PREPARING'
        ? '치어가 스트림 키를 준비하고 있어요. 잠시 뒤 [다시 확인]을 눌러 주세요.'
        : b.status !== 'READY' || !key
          ? '아직 스트림 키가 없어요. 치어 스튜디오의 방송 관리에서 스트림 키를 먼저 만들어 주세요.'
          : !/^rtmps?:\/\/[^\s/]+/i.test(server)
            ? '치어의 송출 서버 주소를 읽지 못했어요.'
            : null;
  return { server, key, quality, problem };
}

/** 치어 화질을 스튜디오 설정 칸 값으로 (해상도는 1080p·720p, FPS는 60·30만 있다) */
export const qualityToStream = (q: ChearQuality) => ({
  resolution: q.height >= 1080 ? ('1920x1080' as const) : ('1280x720' as const),
  fps: q.fps >= 50 ? (60 as const) : (30 as const),
  bitrate: q.kbps,
});

export type ChearWidgetKind = 'chearChat' | 'chearAlert';
export const isChearKind = (k: string): k is ChearWidgetKind => k === 'chearChat' || k === 'chearAlert';

/** 위젯 페이지 주소. 알림창 키는 비밀값이라 메인 프로세스에서만 부른다 */
export function chearWidgetUrl(kind: ChearWidgetKind, a: { host: string; channelKey: string; alertKey: string }, o: Record<string, string | number | boolean> = {}): string | null {
  if (kind === 'chearAlert') return a.alertKey ? `${a.host}/alert/${encodeURIComponent(a.alertKey)}` : null;
  if (!a.channelKey) return null;
  const q = new URLSearchParams();
  if (o.theme === 'dark' || o.theme === 'light' || o.theme === 'transparent') q.set('theme', o.theme);
  if (typeof o.fontSize === 'number') q.set('fontSize', String(Math.min(24, Math.max(12, Math.round(o.fontSize)))));
  if (typeof o.badges === 'boolean') q.set('badges', o.badges ? '1' : '0');
  if (typeof o.donation === 'boolean') q.set('donation', o.donation ? '1' : '0');
  if (typeof o.fade === 'number') q.set('fade', String(Math.min(60, Math.max(0, Math.round(o.fade)))));
  return `${a.host}/embed/${encodeURIComponent(a.channelKey)}/overlay?${q}`;
}
