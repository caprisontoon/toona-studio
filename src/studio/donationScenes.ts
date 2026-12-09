// 후원 연동 장면 전환 (실행). 규칙·계산은 sceneRules.ts.
// - 새로 들어온 후원(투네이션 서버·예시 데이터·테스트 위젯 모두 dataStore.donations로 들어온다)을 보고 규칙에 맞으면 방송 장면을 바꾼다.
// - 스튜디오 모드면 방송 화면(programSceneId)만 바꾸고 편집 화면은 그대로 둔다.
// - N초 뒤 원래 장면으로 돌아간다. 그사이 사용자가 장면을 직접 바꾸면 돌아가지 않는다.
import { api, dataStore } from '../state/app';
import type { Donation } from '../types';
import { MAX_RULES, matchRule, nextRun, returnScene, type RuleRun, type SceneRule, type SceneRules } from './sceneRules';
import { selectScene, setProgramScene, sid, studioStore } from './store';

let run: RuleRun | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

/** 방송에 나가는 장면 */
const onAir = () => {
  const s = studioStore.get();
  return s.studioMode ? s.programSceneId : s.activeSceneId;
};

function switchTo(id: string) {
  if (studioStore.get().studioMode) setProgramScene(id);
  else selectScene(id);
}

function applyRule(rule: SceneRule, who?: string) {
  const s = studioStore.get();
  const scene = s.scenes.find((x) => x.id === rule.sceneId);
  if (!scene) return;
  const current = onAir();
  // 앞선 전환 중에 사용자가 장면을 직접 바꿨으면 그 전환은 끝난 것으로 본다 (돌아갈 곳이 사용자가 고른 장면이 되게)
  const prev = run && current === run.sceneId ? run : null;
  run = nextRun(prev, rule, current, Date.now());
  clearTimeout(timer);
  if (current !== rule.sceneId) switchTo(rule.sceneId);
  api.toast(`${who ? `${who}님 후원 · ` : ''}「${scene.name}」 장면으로 바꿨어요${rule.seconds ? ` (${rule.seconds}초)` : ''}`, 'info', 2500);
  if (!run) return;
  const r = run;
  timer = setTimeout(() => {
    if (run !== r) return;
    run = null;
    const st = studioStore.get();
    const back = returnScene(r, onAir(), st.scenes.map((x) => x.id));
    if (back) switchTo(back);
  }, r.until - Date.now());
}

function onDonation(d: Donation) {
  const s = studioStore.get();
  const cfg = s.sceneRules;
  if (!cfg.enabled || (cfg.liveOnly && s.live.state !== 'live')) return;
  // 스튜디오 모드에서 방송을 검정 화면으로 해 둔 동안(쉬는 시간)에는 장면을 바꾸지 않는다
  if (s.studioMode && s.programBlack) return;
  const rule = matchRule(cfg.rules, d, s.scenes.map((x) => x.id));
  if (rule) applyRule(rule, d.nickname);
}

/** 규칙 시험: 켜짐·방송 중 조건 없이 바로 바꿔 본다 */
export function testRule(rule: SceneRule) {
  if (!studioStore.get().scenes.some((x) => x.id === rule.sceneId)) return api.toast('장면을 먼저 골라 주세요', 'error');
  applyRule(rule);
}

export function initDonationScenes() {
  if (started) return;
  started = true;
  const seen = new Set(dataStore.get().donations.map((d) => d.id));
  let last = dataStore.get().donations;
  dataStore.subscribe(() => {
    const list = dataStore.get().donations;
    if (list === last) return;
    last = list;
    // 처음 받는 목록(로그인·다시 불러오기)의 지난 후원은 무시하고, 방금(1분 안) 들어온 것만
    const fresh = list.filter((d) => !seen.has(d.id));
    for (const d of fresh) seen.add(d.id);
    const now = Date.now();
    for (const d of fresh.reverse()) if (now - d.createdAt < 60_000) onDonation(d);
  });
}

// ------------------------------------------------------------------ 규칙 고치기 (설정 창·AI 에이전트)

export function setSceneRules(patch: Partial<SceneRules>) {
  studioStore.set((s) => ({ sceneRules: { ...s.sceneRules, ...patch } }));
}

export function addRule(init: Partial<Omit<SceneRule, 'id'>> = {}): SceneRule | null {
  const s = studioStore.get();
  if (s.sceneRules.rules.length >= MAX_RULES) return null;
  const other = s.scenes.find((x) => x.id !== onAir()) ?? s.scenes[0];
  const rule: SceneRule = { id: sid('r'), enabled: true, kind: 'any', minCash: 0, sceneId: other?.id ?? '', seconds: 10, ...init };
  setSceneRules({ rules: [...s.sceneRules.rules, rule] });
  return rule;
}

export const updateRule = (id: string, patch: Partial<Omit<SceneRule, 'id'>>) =>
  studioStore.set((s) => ({ sceneRules: { ...s.sceneRules, rules: s.sceneRules.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) } }));

export const removeRule = (id: string) => studioStore.set((s) => ({ sceneRules: { ...s.sceneRules, rules: s.sceneRules.rules.filter((r) => r.id !== id) } }));
