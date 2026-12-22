// [테스트 위젯] (스트림랩스 Test Widgets 자리)
// - 통합 알림창: 로그인했으면 투네이션 서버에 테스트 알림을 부탁한다 → 방송 화면의 실제 알림창에 뜬다 (하루 횟수 제한 있음)
// - 나머지 위젯(또는 로그인 전): 이 PC의 미리보기에 테스트 후원을 넣는다
import { api } from '../state/app';
import { desktop } from '../platform';
import { accountLinked } from './engine';
import type { Donation, DonationKind } from '../types';

export const TESTS: { kind: DonationKind; label: string; cash: number; text: string }[] = [
  { kind: 'text', label: '후원', cash: 5000, text: '테스트 후원이에요! 방송 잘 보고 있어요' },
  { kind: 'voice', label: '음성 후원', cash: 3000, text: '(음성) 안녕하세요~' },
  { kind: 'video', label: '영상 후원', cash: 10000, text: '이 영상 같이 봐요' },
  { kind: 'drawing', label: '그림 후원', cash: 2000, text: '그림 선물' },
  { kind: 'roulette', label: '룰렛', cash: 3000, text: '룰렛 돌리기' },
  { kind: 'signature', label: '시그니처', cash: 30000, text: '시그니처 후원' },
];

const NAMES = ['치즈냥', '피곤한고양이', '새벽감성', '라면한그릇', '도토리묵'];
let seq = 1;

export function fireTest(kind: DonationKind) {
  const t = TESTS.find((x) => x.kind === kind) ?? TESTS[0];
  const d: Donation = {
    id: `test-${Date.now()}-${seq++}`,
    kind,
    donorId: 'test',
    nickname: NAMES[Math.floor(Math.random() * NAMES.length)],
    account: 'test***@toon.at',
    cash: t.cash,
    createdAt: Date.now(),
    text: t.text,
    item: kind === 'roulette' ? '노래 한 곡' : undefined,
  };
  api.ingestLive(d);
}

/** 테스트 알림 종류 번호: 후원 알림 (크리에이터 페이지의 테스트 버튼과 같은 값) */
const TEST_DONATION = 101;

/** 방송 화면의 통합 알림창에 테스트 알림 띄우기 */
export async function fireAlertTest() {
  const server = desktop?.server;
  if (!server || !accountLinked()) return fireTest('text');
  try {
    const r = await server.call({ method: 'GET', path: `/dapi/streamer/submit/test?code=${TEST_DONATION}&amount=1000` });
    const body = (r.body && typeof r.body === 'object' ? r.body : {}) as { remain?: unknown; error?: unknown };
    if (JSON.stringify(body).includes('test_limit_exceeded')) return api.toast('오늘 쓸 수 있는 테스트 알림을 모두 썼어요.', 'error', 5000);
    if (r.status !== 200 || body.error) throw new Error(`서버 응답 ${r.status}`);
    api.toast(typeof body.remain === 'number' ? `테스트 알림을 보냈어요 (오늘 ${body.remain}번 남음)` : '테스트 알림을 보냈어요');
  } catch (e) {
    api.toast(`테스트 알림을 보내지 못했어요: ${(e as Error).message}`, 'error', 5000);
  }
}
