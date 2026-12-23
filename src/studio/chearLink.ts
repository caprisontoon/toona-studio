// 치어 계정 연결 — 화면 쪽. 상태를 받아 두고, 송출 설정·함께 송출 대상이 '보낼 수 있음'을 알게 한다.
// 로그인과 요청은 메인 프로세스가 한다 (electron/chear.ts). 토큰·스트림 키는 여기로 오지 않는다.
import { CHEAR_OFF, qualityToStream, type ChearInfo } from '../api/chear';
import { desktop } from '../platform';
import { api } from '../state/app';
import { sid, studioStore } from './store';
import { MAX_TARGETS, newTarget } from './streamTargets';

/** 치어 연결은 설치형에서만 된다 (웹 화면은 로그인 창과 엔진이 없다) */
export const canLinkChear = !!desktop?.chear;

function apply(chear: ChearInfo) {
  const ready = chear.state === 'ready' && !chear.streamProblem;
  studioStore.set((s) => ({
    chear,
    stream: {
      ...s.stream,
      chear: ready ? { recommend: chear.quality } : null,
      // 치어 대상은 키를 메인 프로세스가 받아 오므로, 연결돼 있으면 '키가 있음'과 같다
      targets: s.stream.targets.map((t) => (t.chear && t.keySaved !== ready ? { ...t, keySaved: ready } : t)),
    },
  }));
}

export function initChear() {
  const c = desktop?.chear;
  if (!c) return;
  void c.info().then(apply);
  return c.onInfo(apply);
}

/** 로그인 창을 띄운다. 이미 치어로 방송하게 골라 두었으면 권장 화질까지 맞춘다. 돌려주는 값: 실패 이유 */
export async function loginChear(): Promise<string | null> {
  const r = await desktop!.chear.login();
  if (!r.ok) return r.error;
  if (studioStore.get().stream.platform === 'chear') matchChearQuality();
  return null;
}

export async function logoutChear(everything: boolean) {
  await desktop!.chear.logout(everything);
  apply(CHEAR_OFF);
}

/** 해상도·FPS·비트레이트를 치어 권장값으로 */
export function matchChearQuality() {
  const q = studioStore.get().chear.quality;
  if (!q) return;
  studioStore.set((s) => ({ stream: { ...s.stream, ...qualityToStream(q) } }));
  api.toast(`치어 권장 화질로 맞췄어요 (${q.height}p · ${q.fps}fps · ${q.kbps.toLocaleString()}kbps)`);
}

/** 방송 플랫폼을 치어로. 치어 스트림 키는 하나라 함께 송출의 치어 대상은 꺼 둔다 (같은 키로 두 번 보내면 서로 끊는다) */
export function pickChearPlatform() {
  studioStore.set((s) => ({ stream: { ...s.stream, platform: 'chear', method: 'key', targets: s.stream.targets.map((t) => (t.chear ? { ...t, enabled: false } : t)) } }));
  matchChearQuality();
}

/** 함께 송출에 치어 더하기 */
export function addChearTarget() {
  const s = studioStore.get();
  if (s.stream.targets.length >= MAX_TARGETS) return;
  const t = { ...newTarget(sid('t'), 'horizontal'), name: '치어', chear: true, keySaved: !!s.stream.chear };
  studioStore.set({ stream: { ...s.stream, targets: [...s.stream.targets, t] } });
}
