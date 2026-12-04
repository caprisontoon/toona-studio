// [테스트 위젯] (스트림랩스 Test Widgets 자리): 이 PC의 미리보기·미니 피드에 테스트 후원을 넣는다.
// 방송에 나가는 실제 알림창 테스트는 투네이션 서버의 테스트 알림 API를 확인한 뒤 연결한다.
import { api } from '../state/app';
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
