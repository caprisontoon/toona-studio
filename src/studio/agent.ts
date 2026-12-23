// 방송 도우미(AI 에이전트, 목업): 정해진 말을 알아듣고(agentBrain.ts), 계획 카드 → 승인 → 적용 → 되돌리기로 일한다.
// - 바꾸는 일은 모두 계획 카드를 거친다 (점검 [고치기]·문제 해결 포함, 송출 설정만 설정 창). 방송 시작·종료처럼 되돌릴 수 없는 일은 빨강 카드.
// - 한 문장에 여러 명령이면 계획 카드가 여러 장 → [모두 적용]
// - 상황별 일: 방송 전(점검·장면 만들기·최적화), 방송 중(자리 비움·후원 감사·클립·공지·마이크), 방송 뒤(정리 카드)
// - 먼저 알리기(agentWatch.ts): 방송 중 마이크가 오래 꺼져 있음 · 끊김 · 방송이 끝나면 정리
// 실제 AI로 바꿀 때: detectIntent 자리를 AI가 맡고, 아래 plan* 함수들이 도구가 된다.
import { api, dataStore } from '../state/app';
import { desktop } from '../platform';
import { engineProblem, engineStore, recordStats, runOptimize, saveReplay, toggleReplay } from './engine';
import { ENCODER_IDS, optimizeToSettings } from './engineSpec';
import { diagnose, findScene, planSettings, streamChanges, type SettingChange, type SettingsPatch, type SettingsPlan } from './agentSettings';
import { detectIntent, similar, splitCommands, switchTarget, type Intent } from './agentBrain';
import { troubleshoot, type HelpFix, type HelpTopic } from './agentHelp';
import { pickTemplate, templateById, uniqueSceneName, type SceneTemplate, type TemplateId } from './sceneTemplates';
import { buildRecap, thanksList, thanksSince } from './streamRecap';
import { addRule, setSceneRules } from './donationScenes';
import { goLiveCheck, planTargets } from './streamTargets';
import { targetKeys } from './streamKey';
import { dualOutputBlock, MODE_MESSAGES, outputsBusy } from './modes';
import { makeFilter } from './filters';
import {
  bitrateRange,
  makeSource,
  micChannel,
  programScene,
  selectScene,
  setRecord,
  setProgramScene,
  setStudioMode,
  resLabel,
  setHighlight,
  sid,
  streamReady,
  studioStore,
  updateScene,
  type AgentCard,
  type AgentMessage,
  type PlanItem,
  type Scene,
  type StudioSource,
  type StudioState,
} from './store';

type Snapshot = Pick<StudioState, 'scenes' | 'activeSceneId' | 'programSceneId' | 'mixer' | 'stream' | 'record' | 'dualOutput' | 'globalHotkeys' | 'sceneRules' | 'away'> & { pausedAlert: boolean; usage: boolean };
/**
 * 되돌리기 기록: 적용 직전(before)·직후(after) 상태.
 * 되돌릴 때는 지금 값이 after와 같은 항목만 before로 돌린다 → 적용한 뒤 사용자가(또는 다른 카드가) 바꾼 것은 덮어쓰지 않는다.
 */
const undoStack = new Map<string, { before: Snapshot; after: Snapshot; collectionId: string }>();
/** 승인 대기 중인 계획의 실행 함수: 적용 뒤 요약을 돌려준다 */
type Result = { summary: string; sub?: string; after?: () => void };
const pending = new Map<string, () => Result>();

const push = (m: Omit<AgentMessage, 'id'>) => {
  const id = sid('m');
  studioStore.set((s) => ({ agent: [...s.agent, { ...m, id }].slice(-200) }));
  return id;
};
const say = (text: string, card?: AgentCard) => push({ role: 'agent', text, card });
const patchMsg = (id: string, patch: Partial<AgentMessage>) => studioStore.set((s) => ({ agent: s.agent.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
const msg = (id: string) => studioStore.get().agent.find((x) => x.id === id);
const isLive = (s = studioStore.get()) => s.live.state === 'live' || s.live.state === 'starting';

function takeSnapshot(): Snapshot {
  const s = studioStore.get();
  const d = dataStore.get();
  return {
    scenes: structuredClone(s.scenes),
    activeSceneId: s.activeSceneId,
    programSceneId: s.programSceneId,
    mixer: structuredClone(s.mixer),
    stream: { ...s.stream },
    record: { ...s.record },
    dualOutput: s.dualOutput,
    globalHotkeys: s.globalHotkeys,
    sceneRules: structuredClone(s.sceneRules),
    away: s.away,
    pausedAlert: d.paused.alert,
    usage: d.usageMaster,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 어디서든 에이전트 부르기 ([소스] 탭 아래 입력 버튼, Ctrl+K) */
export function focusAgent() {
  studioStore.set((s) => ({ dock: { open: true, tab: 'agent' }, agentFocus: s.agentFocus + 1 }));
}

/** 대화 지우기 (처음 인사만 남긴다) */
export function clearAgent() {
  pending.clear();
  undoStack.clear();
  studioStore.set((s) => ({ agent: s.agent.slice(0, 1) }));
}

export function runAgent(text: string) {
  const t = text.trim();
  if (!t || studioStore.get().agentBusy) return;
  push({ role: 'user', text: t });
  studioStore.set({ agentBusy: true, dock: { open: true, tab: 'agent' } });
  // AI 응답 지연 흉내
  setTimeout(() => {
    studioStore.set({ agentBusy: false });
    respond(t);
  }, 500);
}

/** 이 조각을 명령으로 알아듣는지 (여러 명령 나누기에 쓴다) */
function known(piece: string) {
  const i = detectIntent(piece);
  if (!i) return false;
  if (i.id !== 'settings') return true;
  return !!planSettings(piece, settingsCtx()) || !!switchTarget(piece);
}

function respond(t: string) {
  const parts = splitCommands(t, known);
  if (parts.length > 1) say(`${parts.length}가지를 할게요. 하나씩 계획을 보여 드릴게요.`);
  for (const p of parts) handle(detectIntent(p), p);
}

function handle(i: Intent | null, t: string) {
  if (!i) return;
  switch (i.id) {
    case 'help':
      return say('이런 일을 할 수 있어요. 눌러서 바로 시켜 보세요.', { kind: 'help' });
    case 'checks':
      return runChecks();
    case 'scene':
      return planScene(i.text);
    case 'away':
      return planAway();
    case 'back':
      return planBack();
    case 'thanks':
      return showThanks();
    case 'recap':
      return showRecap();
    case 'clip':
      return clip();
    case 'mic':
      return planMic(i.muted);
    case 'alerts':
      return i.pause ? planPauseAlerts(i.minutes) : planResumeAlerts();
    case 'notice':
      return planNotice(i.text, i.show);
    case 'optimize':
      return void agentOptimize();
    case 'diagnose':
      return agentDiagnose();
    case 'trouble':
      return runTrouble(i.topic);
    case 'start':
      return planStartStream();
    case 'stop':
      return planStopStream();
    case 'switch':
      return planSwitchScene(i.name);
    case 'settings': {
      const sp = planSettings(t, settingsCtx());
      if (sp) return proposeSettings(sp);
      const target = switchTarget(t);
      if (target) return planSwitchScene(target);
      const near = similar(t);
      if (near.length) return say('정확히 알아듣지 못했어요. 이걸 말씀하신 건가요?', { kind: 'suggest', items: near.map((c) => ({ label: c.label, say: c.say })) });
      return say('아직 이 말은 알아듣지 못해요. 아래에서 할 수 있는 일을 골라 보세요.', { kind: 'help' });
    }
  }
}

// ------------------------------------------------------------------ 계획 카드

function proposePlan(text: string, plan: { title: string; items: PlanItem[]; risk?: 'confirm'; sceneName?: string }, run: () => Result) {
  const id = push({ role: 'agent', text, plan: { ...plan, status: 'pending' } });
  pending.set(id, () => {
    const before = takeSnapshot();
    const collectionId = studioStore.get().collectionId;
    const r = run();
    undoStack.set(id, { before, after: takeSnapshot(), collectionId });
    return r;
  });
  studioStore.set({ dock: { open: true, tab: 'agent' } });
  return id;
}

export function applyPlan(id: string) {
  const run = pending.get(id);
  const m = msg(id);
  if (!run || !m?.plan) return;
  pending.delete(id);
  const r = run();
  patchMsg(id, { plan: { ...m.plan, status: 'applied', summary: r.summary, sub: r.sub } });
  r.after?.();
}

/** 승인 대기 중인 계획 (빨강 카드는 빼고: 하나씩 확인해야 한다) */
export const pendingPlans = (s = studioStore.get()) => s.agent.filter((m) => m.plan?.status === 'pending' && m.plan.risk !== 'confirm' && pending.has(m.id)).map((m) => m.id);

/** [모두 적용] */
export function applyAll() {
  for (const id of pendingPlans()) applyPlan(id);
}

export function cancelPlan(id: string) {
  pending.delete(id);
  const m = msg(id);
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'canceled', summary: `취소됨 · ${m.plan.title}` } });
}

export const canUndo = (id: string) => undoStack.has(id);

export function undo(id: string) {
  const rec = undoStack.get(id);
  if (!rec) return;
  const m = msg(id);
  if (rec.collectionId !== studioStore.get().collectionId) {
    // 다른 컬렉션의 장면을 지금 컬렉션에 덮어쓰면 장면이 사라진다
    undoStack.delete(id);
    if (m?.plan) patchMsg(id, { plan: { ...m.plan, sub: '장면 컬렉션을 바꿔서 되돌릴 수 없어요' } });
    else patchMsg(id, { undoable: false });
    return say('그 뒤에 장면 컬렉션을 바꿔서 되돌릴 수 없어요. 원래 컬렉션으로 돌아간 뒤에도 직접 고쳐 주세요.');
  }
  undoStack.delete(id);
  const { before, after } = rec;
  const now = takeSnapshot();
  const keys = ['scenes', 'activeSceneId', 'programSceneId', 'mixer', 'stream', 'record', 'dualOutput', 'globalHotkeys', 'sceneRules', 'away'] as const;
  const patch: Partial<StudioState> = {};
  let skipped = 0;
  for (const k of keys) {
    if (same(before[k], after[k])) continue; // 이 카드가 바꾸지 않은 것
    if (same(now[k], after[k])) (patch as Record<string, unknown>)[k] = before[k];
    else skipped++; // 적용한 뒤 또 바뀜 → 그대로 둔다
  }
  // 방송 중에는 가로/세로 모드를 바꾸지 않는다 (modes.ts 규칙)
  if ('dualOutput' in patch && dualOutputBlock(studioStore.get(), patch.dualOutput!)) {
    delete patch.dualOutput;
    skipped++;
  }
  // 없어진 장면을 가리키지 않게
  const scenesAfter = patch.scenes ?? studioStore.get().scenes;
  if (patch.activeSceneId && !scenesAfter.some((x) => x.id === patch.activeSceneId)) delete patch.activeSceneId;
  studioStore.set({ ...patch, selectedSourceId: null });
  setHighlight(null);
  const d = dataStore.get();
  if (before.pausedAlert !== after.pausedAlert) {
    if (d.paused.alert === after.pausedAlert) {
      api.togglePause('alert');
      cancelAlertTimer();
    } else skipped++;
  }
  if (before.usage !== after.usage) {
    if (d.usageMaster === after.usage) api.setUsageMaster(before.usage);
    else skipped++;
  }
  const sub = skipped ? '적용한 뒤 직접 바꾼 것은 그대로 뒀어요' : undefined;
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'undone', summary: `되돌림 · ${m.plan.title}`, sub } });
  else patchMsg(id, { undoable: false });
}

/** 방송에 나가는 장면 바꾸기 (스튜디오 모드면 프로그램도) */
function goScene(id: string) {
  selectScene(id);
  if (studioStore.get().studioMode) setProgramScene(id);
}

// ------------------------------------------------------------------ 장면 만들기 (sceneTemplates.ts)

function planScene(text: string) {
  const tpl = pickTemplate(text);
  if (!tpl) return say('어떤 방송인가요? 고르면 그에 맞게 장면을 만들어 드릴게요. 「롤 방송 장면 만들어 줘」처럼 게임 이름을 말하면 그 게임 화면을 피해서 배치해요.', { kind: 'templates', text });
  planTemplate(tpl);
}

/** 장면 고르기 카드에서 고른 것 */
export function pickSceneTemplate(id: TemplateId, text = '') {
  planTemplate(templateById(id, text));
}

function sourcesOf(tpl: SceneTemplate): StudioSource[] {
  return tpl.sources.map((x) => {
    const src = makeSource(x.kind, x.rect);
    if (x.name) src.name = x.name;
    if (x.locked) src.locked = true;
    if (x.text !== undefined) src.options = { ...src.options, text: x.text };
    if (x.color) src.options = { ...src.options, color: x.color };
    return src;
  });
}

function addTemplateScene(tpl: SceneTemplate): Scene {
  const name = uniqueSceneName(tpl.name, studioStore.get().scenes.map((x) => x.name));
  const scene: Scene = { id: sid('scene'), name, sources: sourcesOf(tpl) };
  studioStore.set((s) => ({ scenes: [...s.scenes, scene] }));
  return scene;
}

function planTemplate(tpl: SceneTemplate) {
  const name = uniqueSceneName(tpl.name, studioStore.get().scenes.map((x) => x.name));
  const live = isLive();
  proposePlan(
    `「${name}」 장면을 이렇게 만들까요? 지금 장면은 그대로 두고 새 장면을 추가해요.${live ? ' 방송 중이라 만든 장면으로 바로 바꾸지는 않아요.' : ''}`,
    { title: `새 장면 「${name}」`, sceneName: name, items: tpl.sources.map((x) => ({ icon: x.kind, name: x.name ?? kindName(x.kind), desc: x.desc, op: '추가' as const })) },
    () => {
      const scene = addTemplateScene(tpl);
      const liveNow = isLive();
      if (!liveNow) selectScene(scene.id);
      setHighlight({ sceneId: scene.id, sourceIds: scene.sources.map((x) => x.id), newScene: true });
      return {
        summary: `적용됨 · 새 장면 「${scene.name}」`,
        sub: `소스 ${scene.sources.length}개 추가 · 방금`,
        after: () => say(liveNow ? `「${scene.name}」 장면을 만들어 두었어요. 장면 목록에서 눌러 바꿀 수 있어요.` : `「${scene.name}」으로 바꿨어요. 미리보기에 점선으로 표시한 게 새로 넣은 소스예요. 위치는 끌어서 바꾸면 돼요.`),
      };
    },
  );
}

const kindName = (k: StudioSource['kind']) => makeSource(k).name;

// ------------------------------------------------------------------ 자리 비움

/** 자리 비움 장면 (있으면 그것, 없으면 null) */
function awayScene(s = studioStore.get()) {
  return s.scenes.find((x) => /(자리\s*비|잠시|휴식|brb)/i.test(x.name)) ?? null;
}

function planAway() {
  const s = studioStore.get();
  if (s.away) return say('이미 자리 비움 중이에요. 돌아오면 「돌아왔어」라고 말하거나 위의 [돌아왔어요]를 눌러 주세요.');
  const scene = awayScene(s);
  const mic = micChannel(s);
  const pauseAlerts = s.agentPrefs.awayPauseAlerts && !dataStore.get().paused.alert;
  const items: PlanItem[] = [
    { icon: 'scene', name: scene ? `「${scene.name}」 장면으로` : '「잠시 자리 비움」 장면 만들어서 바꾸기', desc: '시청자에게 곧 돌아온다고 보여 줘요', op: scene ? '변경' : '추가' },
  ];
  if (!mic.muted) items.push({ icon: 'mic', name: '마이크 끄기', desc: '자리 비운 동안 집 안 소리가 나가지 않게', op: '변경' });
  if (pauseAlerts) items.push({ icon: 'bell', name: '알림 잠시 멈춤', desc: '후원은 쌓였다가 돌아오면 차례로 나와요', op: '변경' });
  proposePlan('잠깐 자리 비울 준비를 할까요? 돌아오면 「돌아왔어」라고 말하면 원래대로 되돌려요.', { title: '자리 비움', items }, () => {
    const now = studioStore.get();
    const target = awayScene(now) ?? addTemplateScene(templateById('away'));
    const prevScene = now.studioMode ? now.programSceneId : now.activeSceneId;
    const micMuted = micChannel(now).muted;
    const alertsPaused = dataStore.get().paused.alert;
    goScene(target.id);
    if (!micMuted) studioStore.set((st) => ({ mixer: st.mixer.map((c) => (c.kind === 'mic' ? { ...c, muted: true } : c)) }));
    if (pauseAlerts && !alertsPaused) api.togglePause('alert');
    studioStore.set({ away: { since: Date.now(), sceneId: prevScene, awaySceneId: target.id, micMuted, alertsPaused } });
    return { summary: '적용됨 · 자리 비움', sub: `「${target.name}」 장면 · 방금` };
  });
}

/** 돌아오기: 계획 카드 없이 바로 (자리 비움을 되돌리는 일이라). 맨 위 [돌아왔어요]·단축키도 이것 */
export function comeBack() {
  const s = studioStore.get();
  const a = s.away;
  if (!a) return false;
  if (s.scenes.some((x) => x.id === a.sceneId)) goScene(a.sceneId);
  if (!a.micMuted) studioStore.set((st) => ({ mixer: st.mixer.map((c) => (c.kind === 'mic' ? { ...c, muted: false } : c)) }));
  if (!a.alertsPaused && dataStore.get().paused.alert) api.togglePause('alert');
  studioStore.set({ away: null });
  const mins = Math.round((Date.now() - a.since) / 60_000);
  const back = s.scenes.find((x) => x.id === a.sceneId)?.name;
  say(`다시 오셨네요! ${mins >= 1 ? `${mins}분 동안 자리를 비웠어요.` : '잠깐 자리를 비웠어요.'}${back ? ` 「${back}」 장면으로 돌아왔어요.` : ''}${!a.micMuted ? ' 마이크도 켰어요.' : ''}`);
  const n = unthanked().length;
  if (n) say(`자리 비운 사이를 포함해 아직 감사 인사를 못 한 후원이 ${n}개 있어요.`, { kind: 'thanks' });
  return true;
}

function planBack() {
  if (!comeBack()) say('지금은 자리 비움 중이 아니에요.');
}

/** 단축키: 자리 비움 ↔ 돌아오기 (계획 카드 없이 바로) */
export function toggleAway() {
  if (comeBack()) return;
  planAway();
  const id = pendingPlans().at(-1);
  if (id) applyPlan(id);
}

// ------------------------------------------------------------------ 후원 감사 · 방송 정리 (streamRecap.ts)

const liveSince = (s = studioStore.get()) => (s.live.state === 'live' ? s.live.since : s.lastLive && s.lastLive.until === null ? s.lastLive.since : null);

/** 감사 인사를 아직 안 한 후원 */
export function unthanked(s = studioStore.get(), d = dataStore.get()) {
  return thanksList(d.donations, thanksSince(liveSince(s) ?? (s.lastLive?.since ?? null), Date.now()), new Set(s.agentThanked));
}

export function markThanked(ids: string[]) {
  studioStore.set((s) => ({ agentThanked: [...new Set([...s.agentThanked, ...ids])] }));
}

function showThanks() {
  const n = unthanked().length;
  if (!n) return say(isLive() ? '이번 방송에 들어온 후원은 모두 감사 인사를 했어요. 새 후원이 오면 여기에 쌓여요.' : '최근 3시간 동안 감사 인사를 안 한 후원이 없어요.');
  say(`감사 인사를 아직 안 한 후원이 ${n}개 있어요. 먼저 온 순서예요. 인사한 뒤 ✓를 눌러 지워 주세요.`, { kind: 'thanks' });
}

/** 방송 정리 (방송 중이면 지금까지) */
export function showRecap(auto = false) {
  const s = studioStore.get();
  const since = liveSince(s) ?? s.lastLive?.since;
  if (!since) return say('아직 정리할 방송이 없어요. 방송을 마치면 시간·후원·감사할 사람을 정리해 드려요.');
  const until = s.live.state === 'live' ? Date.now() : (s.lastLive?.until ?? Date.now());
  const d = engineStore.get().detail;
  const recap = buildRecap({ since, until, donations: dataStore.get().donations, thanked: new Set(s.agentThanked), stats: d ? { total: d.total, dropped: d.dropped } : null });
  say(auto ? '방송 수고하셨어요! 오늘 방송을 정리했어요.' : s.live.state === 'live' ? '지금까지 방송을 정리했어요.' : '오늘 방송을 정리했어요.', { kind: 'recap', recap });
}

// ------------------------------------------------------------------ 클립 · 공지

function clip() {
  const s = studioStore.get();
  if (s.replay === 'live') {
    saveReplay();
    return say(`방금 ${s.record.replaySeconds}초를 파일로 저장했어요. 단축키 Ctrl+Shift+S로도 저장할 수 있어요.`);
  }
  if (!desktop?.engine) return say('방금 장면 저장(리플레이 버퍼)은 설치형 프로그램에서 쓸 수 있어요. 켜 두면 방금 지나간 장면을 언제든 파일로 남길 수 있어요.');
  proposePlan(
    `방금 장면을 저장하려면 리플레이 버퍼를 먼저 켜야 해요. 켜면 지금부터 ${s.record.replaySeconds}초씩 기억해 두었다가, 「방금 장면 저장해 줘」라고 하면 파일로 남겨요.`,
    { title: '리플레이 버퍼 켜기', items: [{ icon: 'gauge', name: '리플레이 버퍼', desc: `최근 ${s.record.replaySeconds}초 기억 · 저장 단축키 Ctrl+Shift+S`, op: '변경' }] },
    () => {
      toggleReplay();
      return { summary: '적용됨 · 리플레이 버퍼 켬', sub: '다음부터 「방금 장면 저장해 줘」' };
    },
  );
}

/** 공지 텍스트 소스 (방송 장면 → 다른 장면 순서로 이름에 '공지'가 든 텍스트) */
function noticeSource(s = studioStore.get()) {
  const prog = programScene(s);
  const isNotice = (x: StudioSource) => x.kind === 'text' && /공지|안내/.test(x.name);
  const here = prog.sources.find(isNotice);
  return here ? { scene: prog, src: here } : null;
}

function planNotice(text: string | null, show: boolean | null) {
  const s = studioStore.get();
  const hit = noticeSource(s);
  const prog = programScene(s);
  if (!text && show === null) {
    const now = hit ? String(hit.src.options?.text ?? '') : '';
    return say(hit ? `지금 공지: 「${now}」 (${hit.src.visible ? '보이는 중' : '숨김'}). 바꾸려면 공지 "새 문구"로 바꿔 줘 처럼 말해 주세요.` : `「${prog.name}」 장면에 공지가 없어요. 공지 "오늘은 10시까지 방송해요" 띄워 줘 처럼 말하면 만들어 드려요.`);
  }
  if (!hit && !text) return say(`「${prog.name}」 장면에 공지가 없어요. 띄울 문구를 따옴표로 같이 말해 주세요.`);
  const visible = show ?? true;
  const items: PlanItem[] = [];
  if (!hit) items.push({ icon: 'text', name: '방송 공지 텍스트', desc: `「${prog.name}」 아래쪽 · ${text}`, op: '추가' });
  else {
    if (text && text !== hit.src.options?.text) items.push({ icon: 'text', name: hit.src.name, desc: `「${hit.src.options?.text ?? ''}」 → 「${text}」`, op: '변경' });
    if (visible !== hit.src.visible) items.push({ icon: 'text', name: hit.src.name, desc: visible ? '보이기' : '숨기기', op: '변경' });
  }
  if (!items.length) return say('공지가 이미 그대로예요.');
  proposePlan(`${isLive() ? '방송 화면의 ' : ''}공지를 이렇게 바꿀까요?`, { title: visible ? '공지 바꾸기' : '공지 숨기기', items }, () => {
    if (!hit) {
      const src = makeSource('text', { x: 0.03, y: 0.88, w: 0.5, h: 0.07 });
      src.name = '방송 공지 텍스트';
      src.options = { ...src.options, text: text!, fontSize: 36 };
      updateScene(prog.id, (sc) => ({ ...sc, sources: [src, ...sc.sources] }));
      setHighlight({ sceneId: prog.id, sourceIds: [src.id], newScene: false });
    } else
      updateScene(hit.scene.id, (sc) => ({ ...sc, sources: sc.sources.map((x) => (x.id === hit.src.id ? { ...x, visible, options: text ? { ...x.options, text } : x.options } : x)) }));
    return { summary: `적용됨 · ${visible ? '공지 바꿈' : '공지 숨김'}`, sub: text ?? undefined };
  });
}

// ------------------------------------------------------------------ 문제 해결 (agentHelp.ts)

function helpCtx(s = studioStore.get()) {
  const d = dataStore.get();
  return { mixer: s.mixer, scene: programScene(s), live: isLive(s), alertsPaused: d.paused.alert, usageMaster: d.usageMaster, loggedIn: d.session.phase === 'ready' };
}

function applyHelpFix(fix: HelpFix, sceneId: string) {
  if (fix.mixer) {
    const filters = new Map((fix.filters ?? []).map((f) => [f.channelId, f.types]));
    studioStore.set((st) => ({ mixer: st.mixer.map((c) => ({ ...c, ...fix.mixer?.[c.id] })) }));
    if (filters.size) studioStore.set((st) => ({ mixer: st.mixer.map((c) => (filters.has(c.id) ? { ...c, filters: [...(c.filters ?? []), ...filters.get(c.id)!.map((t) => makeFilter(t))] } : c)) }));
  } else if (fix.filters) {
    const filters = new Map(fix.filters.map((f) => [f.channelId, f.types]));
    studioStore.set((st) => ({ mixer: st.mixer.map((c) => (filters.has(c.id) ? { ...c, filters: [...(c.filters ?? []), ...filters.get(c.id)!.map((t) => makeFilter(t))] } : c)) }));
  }
  const added: StudioSource[] = (fix.add ?? []).map((k) => makeSource(k));
  if (fix.sources || added.length)
    updateScene(sceneId, (sc) => ({ ...sc, sources: [...added, ...sc.sources.map((x) => (fix.sources?.[x.id] ? { ...x, ...fix.sources[x.id] } : x))] }));
  if (added.length || fix.sources) setHighlight({ sceneId, sourceIds: [...added.map((x) => x.id), ...Object.keys(fix.sources ?? {})], newScene: false });
  if (fix.resumeAlerts && dataStore.get().paused.alert) api.togglePause('alert');
  if (fix.usageOn && !dataStore.get().usageMaster) api.setUsageMaster(true);
}

export function runTrouble(topic: HelpTopic) {
  const s = studioStore.get();
  const r = troubleshoot(topic, helpCtx(s));
  const bad = r.findings.filter((f) => !f.ok).length;
  say(bad ? `「${r.title}」 — 살펴보니 ${bad}가지가 걸려요.` : `「${r.title}」 — 설정은 모두 정상이에요. 아래 해 볼 일을 확인해 주세요.`, { kind: 'trouble', result: r });
  if (!r.fix) return;
  const sceneId = programScene(s).id;
  proposePlan('찾은 것을 한 번에 고칠까요?', { title: `${r.title} 고치기`, items: r.fix.items }, () => {
    applyHelpFix(r.fix!, sceneId);
    return { summary: `적용됨 · ${r.title} 고치기`, sub: `${r.fix!.items.length}가지 · 방금`, after: () => say('고쳤어요. 그래도 그대로면 위의 해 볼 일을 확인하고, 같은 말을 한 번 더 해 주세요.') };
  });
}

// ------------------------------------------------------------------ 마이크 · 알림 · 장면 · 방송

function planStartStream() {
  if (!streamReady()) return say(studioStore.get().stream.platform === 'chear' ? '치어 계정이 연결되지 않았어요. [설정 › 치어 연동]에서 먼저 로그인해 주세요.' : '송출 설정(스트림 키)이 아직 없어요. [설정 › 송출]에서 먼저 넣어 주세요.');
  if (studioStore.get().live.state !== 'off') return say('이미 방송 중이에요.');
  const bad = checkList().filter((c) => !c.ok);
  proposePlan(
    `방송을 시작할까요? 시작하면 바로 시청자에게 보여서 확인을 받아요.${bad.length ? ` 점검에서 ${bad.length}가지가 걸려요: ${bad.map((c) => c.label).join(', ')}.` : ''}`,
    {
      title: '방송 시작',
      risk: 'confirm',
      items: [
        { icon: 'stream', name: `「${programScene().name}」 장면으로 송출을 시작해요`, op: '변경' },
        { icon: 'stream', name: '시작하면 시청자에게 바로 보여요', op: '변경' },
      ],
    },
    () => {
      if (studioStore.get().live.state !== 'off') return { summary: '하지 않음 · 이미 방송 중이에요' };
      startStream();
      return { summary: '실행됨 · 방송을 시작했어요' };
    },
  );
}

function planStopStream() {
  if (studioStore.get().live.state !== 'live') return say('지금은 방송 중이 아니에요.');
  const n = unthanked().length;
  proposePlan(
    `방송을 끝낼까요?${n ? ` 아직 감사 인사를 못 한 후원이 ${n}개 있어요.` : ''} 끝나면 오늘 방송을 정리해 드려요.`,
    { title: '방송 종료', risk: 'confirm', items: [{ icon: 'stream', name: '송출을 멈추고 방송을 끝내요', op: '변경' }] },
    () => {
      if (studioStore.get().live.state !== 'live') return { summary: '하지 않음 · 지금은 방송 중이 아니에요' };
      stopStream();
      return { summary: '실행됨 · 방송을 끝냈어요' };
    },
  );
}

/** 「알림 N분 멈춤」 타이머 (되돌리기·다시 켜기·새로 멈추기 때 취소) */
let alertTimer: ReturnType<typeof setTimeout> | null = null;
function cancelAlertTimer() {
  if (alertTimer) clearTimeout(alertTimer);
  alertTimer = null;
}

function planPauseAlerts(minutes: number) {
  if (dataStore.get().paused.alert) return say('알림은 이미 일시 정지 상태예요.');
  proposePlan(
    `알림을 ${minutes}분 동안 멈출까요? 그동안 온 후원은 쌓였다가 다시 켜면 차례로 나와요.`,
    { title: `알림 ${minutes}분 일시 정지`, items: [{ icon: 'bell', name: '후원 알림 일시 정지', desc: `${minutes}분 뒤 자동으로 다시 켜요`, op: '변경' }] },
    () => {
      if (!dataStore.get().paused.alert) api.togglePause('alert');
      cancelAlertTimer();
      alertTimer = setTimeout(() => {
        alertTimer = null;
        if (!dataStore.get().paused.alert) return;
        const away = studioStore.get().away;
        // 자리 비움 중이면 돌아올 때 켜지게 표시만 바꾼다 (자리 비움이 "원래 멈춰 있었음"으로 기억하고 있어서)
        if (away) return studioStore.set({ away: { ...away, alertsPaused: false } });
        api.togglePause('alert');
        say('알림 일시 정지가 끝나 다시 켰어요.');
      }, minutes * 60_000);
      return { summary: `적용됨 · 알림 ${minutes}분 일시 정지`, sub: '방금' };
    },
  );
}

function planResumeAlerts() {
  if (!dataStore.get().paused.alert) return say('알림은 이미 켜져 있어요.');
  proposePlan('알림 일시 정지를 풀까요? 쌓인 후원이 차례로 나와요.', { title: '알림 다시 켜기', items: [{ icon: 'bell', name: '후원 알림 일시 정지 해제', op: '변경' }] }, () => {
    cancelAlertTimer();
    if (dataStore.get().paused.alert) api.togglePause('alert');
    return { summary: '적용됨 · 알림 다시 켬', sub: '방금' };
  });
}

function planMic(muted: boolean) {
  const mic = micChannel();
  if (mic.muted === muted) return say(muted ? '마이크는 이미 꺼져 있어요.' : '마이크는 이미 켜져 있어요.');
  proposePlan(
    muted ? '마이크를 끌까요? 방송에 목소리가 나가지 않아요. 단축키 M으로도 끄고 켤 수 있어요.' : '마이크를 켤까요?',
    { title: muted ? '마이크 끄기' : '마이크 켜기', items: [{ icon: 'mic', name: mic.name, desc: mic.device, op: '변경' }] },
    () => {
      studioStore.set((s) => ({ mixer: s.mixer.map((c) => (c.id === mic.id ? { ...c, muted, volume: muted ? c.volume : Math.max(60, c.volume) } : c)) }));
      return { summary: `적용됨 · ${muted ? '마이크 끔' : '마이크 켬'}`, sub: '방금' };
    },
  );
}

function planSwitchScene(name: string) {
  const scenes = studioStore.get().scenes;
  const found = findScene(`${name} 장면으로`, scenes) ?? findScene(name, scenes);
  const hit = found && scenes.find((x) => x.id === found.id);
  if (!hit) return say(`「${name}」 장면을 찾지 못했어요. 있는 장면: ${scenes.map((s) => `「${s.name}」`).join(', ')}`);
  const s = studioStore.get();
  const onAir = s.studioMode ? s.programSceneId : s.activeSceneId;
  if (hit.id === onAir) return say(`지금 장면이 이미 「${hit.name}」이에요.`);
  proposePlan(
    `「${hit.name}」 장면으로 바꿀까요?${isLive(s) ? ' 방송 중이라 시청자 화면도 바로 바뀌어요.' : ''}`,
    { title: `「${hit.name}」 장면으로 전환`, items: [{ icon: 'scene', name: hit.name, desc: `소스 ${hit.sources.length}개`, op: '변경' }] },
    () => {
      if (!studioStore.get().scenes.some((x) => x.id === hit.id)) return { summary: `하지 않음 · 「${hit.name}」 장면이 없어졌어요` };
      goScene(hit.id);
      return { summary: `적용됨 · 「${hit.name}」 장면으로 전환`, sub: '방금' };
    },
  );
}

// ------------------------------------------------------------------ 설정 대행 (agentSettings.ts)

const settingsCtx = (s = studioStore.get()) => ({ stream: s.stream, record: s.record, dualOutput: s.dualOutput, studioMode: s.studioMode, live: s.live.state !== 'off', outputs: outputsBusy(s), globalHotkeys: s.globalHotkeys, scenes: s.scenes, sceneRules: s.sceneRules });

/** 설정 적용. 카드를 만든 뒤 상태가 바뀌었을 수 있어 지금 상태로 다시 검사하고, 못 한 것을 돌려준다 */
function applySettings(patch: SettingsPatch): string[] {
  const failed: string[] = [];
  if (patch.stream) studioStore.set((s) => ({ stream: { ...s.stream, ...patch.stream } }));
  if (patch.record) setRecord(patch.record);
  if (patch.studioMode === false) setStudioMode(false);
  if (patch.dualOutput !== undefined) {
    const block = dualOutputBlock(studioStore.get(), patch.dualOutput);
    if (block) failed.push(block === 'live' ? MODE_MESSAGES.dualWhileLive : block === 'output' ? MODE_MESSAGES.dualWhileOutput : MODE_MESSAGES.studioInDual);
    else studioStore.set({ dualOutput: patch.dualOutput });
  }
  if (patch.globalHotkeys !== undefined) studioStore.set({ globalHotkeys: patch.globalHotkeys });
  if (patch.addRule && !addRule(patch.addRule)) failed.push('후원 장면 규칙이 가득 차서(최대 10개) 더 넣지 못했어요.');
  if (patch.sceneRulesEnabled !== undefined) setSceneRules({ enabled: patch.sceneRulesEnabled });
  return failed;
}

const changeItems = (changes: SettingChange[]): PlanItem[] => changes.map((c) => ({ icon: c.icon, name: c.label, desc: `${c.from} → ${c.to}`, op: c.from === '없음' ? '추가' : '변경' }));

/** 바꿀 설정 계획 카드. intro가 있으면 그 말로 시작 */
function proposeSettings(p: SettingsPlan, intro?: string) {
  const notes = p.notes.join(' ');
  if (p.changes.length === 0) return say([intro, notes || '바꿀 게 없어요.'].filter(Boolean).join(' '));
  const s = studioStore.get();
  const busy = s.live.state !== 'off' || !!s.recording;
  const later = p.streamChanged && busy ? ' 방송·녹화 중이라 송출 설정은 끝난 뒤(다음 방송부터) 적용돼요.' : '';
  const title = p.changes.length === 1 ? `${p.changes[0].label} 바꾸기` : `설정 ${p.changes.length}개 바꾸기`;
  proposePlan(`${intro ?? '이렇게 바꿀까요?'}${notes ? ` ${notes}` : ''}${later}`, { title, items: changeItems(p.changes) }, () => {
    const failed = applySettings(p.patch);
    return {
      summary: failed.length ? `일부만 적용됨 · ${title}` : `적용됨 · ${title}`,
      sub: p.changes.map((c) => `${c.label} ${c.to}`).join(' · '),
      after: () => {
        for (const f of failed) say(f);
        if (p.patch.addRule || p.patch.sceneRulesEnabled !== undefined) say('후원 장면 규칙은 [설정 › 후원 장면 전환]에서 보고 고칠 수 있어요.');
      },
    };
  });
}

/** 자동 최적화 대행: 엔진으로 재고 → 추천값을 계획 카드로 */
async function agentOptimize() {
  const s = studioStore.get();
  if (s.live.state !== 'off' || s.recording) return say('방송·녹화 중에는 자동 최적화를 할 수 없어요. 끝난 뒤에 다시 말해 주세요.');
  say('이 PC가 영상을 얼마나 빨리 압축하는지 재 볼게요. 30초~1분쯤 걸려요.');
  studioStore.set({ agentBusy: true });
  let r: Awaited<ReturnType<typeof runOptimize>>;
  try {
    r = await runOptimize();
  } catch (e) {
    return say(`자동 최적화를 하지 못했어요: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    // 실패해도 입력창이 막혀 있지 않게
    studioStore.set({ agentBusy: false });
  }
  if (!r.ok) return say(`자동 최적화를 하지 못했어요: ${r.error}`);
  const rec = optimizeToSettings(r);
  const sc = streamChanges(studioStore.get().stream, rec);
  const src = r.source === 'engine' ? `이 PC에서 잰 결과예요 (믿음 ${{ high: '높음', medium: '보통', low: '낮음' }[r.confidence]}).` : '측정을 못 해 인코더 종류로 추정했어요.';
  if (!sc.patch) return say(`${src} 지금 설정이 추천과 같아요. 그대로 쓰시면 돼요.`);
  proposeSettings({ changes: sc.changes, patch: { stream: sc.patch }, streamChanged: true, notes: r.warnings.slice(0, 2) }, `${src} 이렇게 바꾸면 끊김 없이 방송할 수 있어요.`);
}

/** 끊김 진단: 통계로 원인을 고르고 고칠 설정을 계획 카드로 */
function agentDiagnose() {
  const s = studioStore.get();
  const d = engineStore.get().detail;
  if (s.live.state !== 'live' || !d) {
    studioStore.set({ statsOpen: true });
    return say('끊김 원인은 방송 중일 때 볼 수 있어요. 통계 창을 열어 뒀어요 — 방송을 시작하면 원인별 수치가 보여요. 방송 전이라면 「자동 최적화 해 줘」로 이 PC에 맞는 설정을 먼저 찾아 두세요.');
  }
  const encoders = engineStore.get().status;
  const hw = encoders.state === 'ready' ? (['nvenc', 'qsv', 'amf'] as const).some((k) => ENCODER_IDS[k].some((id) => encoders.encoders.includes(id))) : true;
  const r = diagnose(s.stream, d, hw);
  const lines = r.causes.map((c) => `${c.name} ${c.pct.toFixed(1)}%`).join(' · ');
  if (r.bad.length === 0) return say(`지금은 괜찮아요. ${lines}. 1%를 넘으면 원인과 고칠 방법을 알려 드릴게요.`);
  const head = `가장 큰 원인은 「${r.bad[0].name}」이에요 (${lines}).`;
  const tips = r.tips.join(' ');
  const sc = streamChanges(s.stream, r.want);
  if (!sc.patch) return say(`${head} ${tips}`);
  proposeSettings({ changes: sc.changes, patch: { stream: sc.patch }, streamChanged: true, notes: tips ? [tips] : [] }, `${head} 이렇게 바꿔 볼까요?`);
}

// ------------------------------------------------------------------ 방송 전 점검

export interface CheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

/** 점검 항목 (지금 상태 기준). 경고 항목을 위로 정렬한다 */
export function checkList(s = studioStore.get(), d: { paused: { alert: boolean }; usageMaster: boolean; session?: { phase: string } } = dataStore.get(), problem: string | null | undefined = desktop?.engine ? engineProblem() : undefined): CheckItem[] {
  const scene = programScene(s);
  const mic = micChannel(s);
  const desk = s.mixer.find((c) => c.kind === 'desktop');
  const alert = scene.sources.find((x) => x.kind === 'toonAlert');
  const visible = scene.sources.filter((x) => x.visible).length;
  const [lo, hi] = bitrateRange(s.stream);
  const brOk = s.stream.bitrate >= lo && s.stream.bitrate <= hi;
  const loggedIn = !d.session || d.session.phase === 'ready';
  const checks: CheckItem[] = [
    { id: 'login', label: '투네이션 연결', ok: loggedIn, detail: loggedIn ? '로그인돼 있어요 · 후원·채팅을 받아요' : '로그인하지 않아 후원·채팅을 받을 수 없어요 (오른쪽 위 [로그인])' },
    { id: 'stream', label: '송출 설정', ok: streamReady(s.stream), detail: streamReady(s.stream) ? (s.stream.platform === 'chear' ? '치어 계정에서 자동으로 받아요' : s.stream.key.trim() ? '스트림 키 입력됨' : '저장된 스트림 키 사용') : s.stream.platform === 'chear' ? '치어 계정이 연결되지 않았어요' : '스트림 키가 없어요', fix: 'openStream' },
    // 웹(개발용)에는 엔진이 없어 빼고 본다
    ...(problem === undefined ? [] : [{ id: 'engine', label: '방송 엔진', ok: !problem, detail: problem ?? '준비됐어요' }]),
    { id: 'scene', label: '방송 장면', ok: visible > 0, detail: visible > 0 ? `「${scene.name}」 · 보이는 소스 ${visible}개` : `「${scene.name}」에 보이는 소스가 없어 화면이 비어 보여요`, fix: 'scene' },
    { id: 'mic', label: '마이크', ok: !mic.muted && mic.volume > 20, detail: mic.muted ? '마이크가 꺼져 있어요' : mic.volume > 20 ? `볼륨 ${mic.volume}%` : `볼륨이 너무 낮아요 (${mic.volume}%)`, fix: 'mic' },
    ...(desk ? [{ id: 'desktop', label: '데스크톱 소리 (게임·음악)', ok: !desk.muted, detail: desk.muted ? '꺼져 있어 게임 소리가 나가지 않아요' : `볼륨 ${desk.volume}%`, fix: 'desktop' }] : []),
    { id: 'alertSource', label: '통합 알림창', ok: !!alert?.visible, detail: alert ? (alert.visible ? `「${scene.name}」에 있어요` : '숨겨져 있어요') : `「${scene.name}」에 알림창이 없어요`, fix: 'alertSource' },
    { id: 'alertPause', label: '알림 일시 정지', ok: !d.paused.alert, detail: d.paused.alert ? '알림이 일시 정지된 채예요' : '정상', fix: 'alertPause' },
    { id: 'usage', label: '후원 받기', ok: d.usageMaster, detail: d.usageMaster ? '켜져 있어요' : '후원 사용이 전체 꺼져 있어요', fix: 'usage' },
    {
      id: 'bitrate',
      label: '비트레이트',
      ok: brOk,
      detail: `${s.stream.resolution.replace('x', '×')} ${s.stream.fps}fps · ${s.stream.bitrate.toLocaleString()}kbps${brOk ? '' : s.stream.bitrate < lo ? ' · 권장보다 낮아요' : ' · 권장보다 높아요'}`,
      fix: 'bitrate',
    },
  ];
  // 경고 항목을 위로
  checks.sort((a, b) => Number(a.ok) - Number(b.ok));
  return checks;
}

export function runChecks() {
  const checks = checkList();
  const bad = checks.filter((c) => !c.ok);
  const fixable = bad.filter((c) => c.fix && c.fix !== 'openStream').length;
  push({
    role: 'agent',
    text: bad.length ? `점검을 마쳤어요. ${checks.length}개 중 ${bad.length}개를 확인해 주세요.${fixable > 1 ? ' [모두 고치기]로 한 번에 고칠 수 있어요.' : ''}` : '점검을 마쳤어요. 모두 정상이에요. 방송 준비 끝!',
    checks,
  });
  studioStore.set({ dock: { open: true, tab: 'agent' }, checksRun: true });
}

/** 점검 항목 하나 고치기: 계획에 넣을 줄 + 실행 */
function fixAction(fix: string): { text: string; title: string; item: PlanItem; apply: () => void } | null {
  const s = studioStore.get();
  const scene = programScene(s);
  if (fix === 'alertPause') return { text: '알림 일시 정지를 풀까요?', title: '알림 다시 켜기', item: { icon: 'bell', name: '후원 알림 일시 정지 해제', op: '변경' }, apply: () => dataStore.get().paused.alert && api.togglePause('alert') };
  if (fix === 'mic' || fix === 'desktop') {
    const ch = fix === 'mic' ? micChannel(s) : s.mixer.find((c) => c.kind === 'desktop')!;
    const vol = Math.max(60, ch.volume);
    return {
      text: `${ch.name}를 켜고 볼륨을 맞출까요?`,
      title: `${ch.name} 켜기`,
      item: { icon: 'mic', name: ch.name, desc: `음소거 해제 · 볼륨 ${vol}%`, op: '변경' },
      apply: () => studioStore.set((st) => ({ mixer: st.mixer.map((c) => (c.id === ch.id ? { ...c, muted: false, volume: Math.max(60, c.volume) } : c)) })),
    };
  }
  if (fix === 'alertSource') {
    const alert = scene.sources.find((x) => x.kind === 'toonAlert');
    return {
      text: alert ? '숨겨진 알림창을 다시 보이게 할까요?' : `「${scene.name}」에 통합 알림창을 추가할까요?`,
      title: alert ? '알림창 보이기' : '알림창 추가',
      item: { icon: 'toonAlert', name: '통합 알림창', desc: alert ? '보이기' : `「${scene.name}」 위쪽 가운데`, op: alert ? '변경' : '추가' },
      apply: () => {
        const src = alert ?? makeSource('toonAlert');
        updateScene(scene.id, (x) => ({ ...x, sources: alert ? x.sources.map((y) => (y.id === alert.id ? { ...y, visible: true } : y)) : [src, ...x.sources] }));
        setHighlight({ sceneId: scene.id, sourceIds: [src.id], newScene: false });
      },
    };
  }
  if (fix === 'scene') {
    if (scene.sources.length === 0) return null;
    return {
      text: '숨긴 소스를 모두 보이게 할까요?',
      title: '장면 소스 보이기',
      item: { icon: 'scene', name: scene.name, desc: `소스 ${scene.sources.length}개 보이기`, op: '변경' },
      apply: () => updateScene(scene.id, (x) => ({ ...x, sources: x.sources.map((y) => ({ ...y, visible: true })) })),
    };
  }
  if (fix === 'usage') return { text: '후원 받기를 켤까요?', title: '후원 받기 켜기', item: { icon: 'heart', name: '후원 사용 전체', desc: '켜기', op: '변경' }, apply: () => api.setUsageMaster(true) };
  if (fix === 'bitrate') {
    const [, hi] = bitrateRange(s.stream);
    return {
      text: `${resLabel(s.stream)} ${s.stream.fps}fps 권장값으로 맞출까요?`,
      title: `비트레이트 ${hi.toLocaleString()}kbps`,
      item: { icon: 'gauge', name: '비트레이트', desc: `${s.stream.bitrate.toLocaleString()} → ${hi.toLocaleString()}kbps`, op: '변경' },
      apply: () => studioStore.set((st) => ({ stream: { ...st.stream, bitrate: hi } })),
    };
  }
  return null;
}

const recheck = (summary: string): Result => ({ summary, sub: '방금', after: () => setTimeout(runChecks, 300) });

/** 점검 항목 [고치기]: 송출 설정만 설정 창, 비어 있는 장면은 장면 고르기, 나머지는 계획 카드 */
export function fixCheck(fix: string, openStream: () => void) {
  if (fix === 'openStream') return openStream();
  if (fix === 'scene' && programScene().sources.length === 0) return say('비어 있는 장면이에요. 어떤 방송인지 고르면 소스를 채워 드릴게요.', { kind: 'templates', text: '' });
  const a = fixAction(fix);
  if (!a) return;
  proposePlan(a.text, { title: a.title, items: [a.item] }, () => {
    a.apply();
    return recheck(`적용됨 · ${a.title}`);
  });
}

/** [모두 고치기]: 고칠 수 있는 것을 계획 하나로 (송출 설정은 설정 창이라 빼고 알려 준다) */
export function fixAll(openStream: () => void) {
  const bad = checkList().filter((c) => !c.ok && c.fix);
  const acts = bad.map((c) => fixAction(c.fix!)).filter((x): x is NonNullable<typeof x> => !!x);
  const needStream = bad.some((c) => c.fix === 'openStream');
  if (!acts.length) return needStream ? openStream() : undefined;
  proposePlan(`점검에서 걸린 ${acts.length}가지를 한 번에 고칠까요?${needStream ? ' 스트림 키는 설정 창에서 직접 넣어 주세요.' : ''}`, { title: `점검 ${acts.length}가지 고치기`, items: acts.map((a) => a.item) }, () => {
    for (const a of acts) a.apply();
    return recheck(`적용됨 · 점검 ${acts.length}가지 고치기`);
  });
}

// ------------------------------------------------------------------ 방송 중 먼저 알리기

/** [계획 만들기]: 바로 바꾸지 않고 에이전트 탭에 계획 카드를 만든다 */
export function noticeToPlan() {
  studioStore.set({ notice: null });
  const s = studioStore.get();
  const now = s.stream.bitrate;
  const kbps = Math.max(1500, Math.round((now * 0.75) / 500) * 500);
  proposePlan('끊긴 프레임을 줄이려고 비트레이트를 낮추는 계획이에요. 화질은 조금 낮아지지만 끊김이 줄어요.', { title: `비트레이트 ${kbps.toLocaleString()}kbps`, items: [{ icon: 'gauge', name: '비트레이트', desc: `${now.toLocaleString()} → ${kbps.toLocaleString()}kbps`, op: '변경' }] }, () => {
    studioStore.set((st) => ({ stream: { ...st.stream, bitrate: kbps } }));
    return { summary: `적용됨 · 비트레이트 ${kbps.toLocaleString()}kbps`, sub: '방금' };
  });
}
export const dismissNotice = () => studioStore.set({ notice: null });

/** 마이크 켜기 (먼저 알리기 카드의 버튼: 계획 없이 바로) */
export function unmuteMic() {
  studioStore.set((st) => ({ notice: null, mixer: st.mixer.map((c) => (c.kind === 'mic' ? { ...c, muted: false, volume: Math.max(60, c.volume) } : c)) }));
}


// ------------------------------------------------------------------ 송출
// 설치형: 방송 엔진(OBS)으로 실제 송출한다 (engine.ts → electron/obsEngine.ts). 상태는 엔진 알림으로 바뀐다.
// 웹(개발용): 엔진이 없어 흉내만 낸다.

let statsTimer: ReturnType<typeof setInterval> | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

type OutState = StudioState['targetStatus'][string]['state'];
const ACTIVE: OutState[] = ['starting', 'live', 'reconnecting'];
/** 지금 나가고 있는(시작·다시 연결 포함) 출력인지. 'main' = 기본 송출 */
export const outputActive = (id: string, s = studioStore.get()) => ACTIVE.includes(s.targetStatus[id]?.state ?? 'off');

/**
 * 송출 시작 (다중 송출).
 * - main: 기본 송출(설정 › 방송)도 시작
 * - targets: sync = 켜짐 + 같이 시작인 대상, all = 켜진 대상 모두, 또는 대상 id 목록
 * 이미 나가는 출력은 그대로 둔다. 시작했으면 true
 */
export function startOutputs(o: { main: boolean; targets: 'sync' | 'all' | string[] }) {
  const st = studioStore.get();
  const fresh = st.live.state === 'off';
  if (!fresh && st.live.state === 'stopping') return false;
  const main = o.main && !outputActive('main', st);
  if (main && !streamReady()) {
    api.toast(st.stream.platform === 'chear' ? '치어 계정으로 방송할 수 없어요. 설정 › 송출에서 치어 연결을 확인해 주세요.' : '기본 송출의 스트림 키가 없어요. 설정 › 송출에서 넣어 주세요.', 'error', 6000);
    return false;
  }
  if (main && st.stream.method !== 'key') {
    api.toast('계정 연결 송출은 다음 단계예요. 지금은 스트림 키로 방송해 주세요.', 'error', 5000);
    return false;
  }
  const plan = planTargets(st.stream.targets, targetKeys.get(), st.dualOutput, o.targets);
  // 치어 스트림 키는 하나라, 기본 송출이 치어면 함께 송출의 치어는 보내지 않는다 (같은 키로 두 번 보내면 서로 끊는다)
  const targets = plan.start.filter((t) => !outputActive(t.id, st) && !(t.chear && st.stream.platform === 'chear'));
  if (!main && !targets.length) {
    if (plan.skipped.length) api.toast(`보낼 수 없어요 — ${plan.skipped.map((x) => `${x.name}: ${x.reason}`).join(' · ')}`, 'error', 8000);
    return false;
  }
  // 시작 전 검사 (라이브 하기 창 말고 단축키·에이전트·기능 창으로 시작해도 같은 규칙). 처음 시작할 때만
  if (fresh) {
    const check = goLiveCheck(targets, { dual: st.dualOutput, bitrate: st.stream.bitrate, encoder: st.stream.encoder });
    if (check.block) {
      api.toast(check.block, 'error', 8000);
      return false;
    }
  }
  if (desktop?.engine) {
    const problem = engineProblem();
    if (problem) {
      api.toast(problem, 'error', 6000);
      return false;
    }
  }
  if (plan.skipped.length) api.toast(`함께 송출에서 뺐어요 — ${plan.skipped.map((x) => `${x.name}: ${x.reason}`).join(' · ')}`, 'error', 8000);
  const starting = [...(main ? ['main'] : []), ...targets.map((t) => t.id)];
  studioStore.set((s) => ({
    ...(fresh ? { live: { state: 'starting' as const } } : {}),
    targetStatus: { ...(fresh ? {} : s.targetStatus), ...Object.fromEntries(starting.map((id) => [id, { state: 'starting' as const }])) },
  }));
  if (desktop?.engine) {
    const fail = (ids: string[], error: string) => {
      studioStore.set((s) => {
        const next = { ...s.targetStatus };
        for (const id of ids) next[id] = { state: 'off', error };
        const anyOn = Object.values(next).some((t) => t.state !== 'off');
        return { targetStatus: anyOn ? next : {}, ...(anyOn ? {} : { live: { state: 'off' as const } }) };
      });
      api.toast(error, 'error', 8000);
    };
    const enc = { encoder: st.stream.encoder, bitrate: st.stream.bitrate };
    if (main)
      void desktop.engine.startStream({ ...(st.stream.platform === 'chear' ? { chear: true, server: '', key: '' } : { server: st.stream.server, key: st.stream.key.trim() }), ...enc, targets }).then((r) => {
        if (!r.ok) fail(starting, r.error);
      });
    else
      void desktop.engine.startTargets({ targets, ...enc }).then((r) => {
        if (!r.ok) fail(starting, r.error);
      });
    return true;
  }
  simStart(starting);
  return true;
}

/** [라이브 하기]: 기본 송출 + 같이 시작할 대상 */
export function startStream() {
  if (studioStore.get().live.state !== 'off') return false;
  if (!streamReady()) return false;
  return startOutputs({ main: true, targets: 'sync' });
}

/** [모두 시작]: 기본 송출(스트림 키가 있으면) + 켜진 대상 모두 */
export function startAll() {
  return startOutputs({ main: streamReady(), targets: 'all' });
}

/** 출력 멈추기: 'main' = 기본 송출, 나머지는 대상 id (기본 송출을 멈추면 '같이 멈춤' 대상도 멈춘다) */
export function stopOutputs(ids: string[]) {
  const st = studioStore.get();
  const on = ids.filter((id) => (st.targetStatus[id]?.state ?? 'off') !== 'off' && st.targetStatus[id]?.state !== 'stopping');
  if (!on.length) return;
  // 남는 출력이 없으면 [방송 종료]와 같다
  const rest = Object.entries(st.targetStatus).filter(([id, t]) => !on.includes(id) && t.state !== 'off' && t.state !== 'stopping');
  const syncStops = on.includes('main') ? st.stream.targets.filter((t) => t.syncStop).map((t) => t.id) : [];
  if (rest.every(([id]) => syncStops.includes(id))) return stopStream();
  if (desktop?.engine) {
    studioStore.set((s) => ({ targetStatus: { ...s.targetStatus, ...Object.fromEntries(on.map((id) => [id, { state: 'stopping' as const }])) } }));
    const targets = on.filter((id) => id !== 'main');
    if (targets.length) desktop.engine.stopTargets(targets);
    if (on.includes('main')) desktop.engine.stopMain();
    return;
  }
  simStop([...on, ...syncStops.filter((id) => outputActive(id, st))]);
}

/** 켜진 대상 모두 멈추기 (기본 송출은 그대로) */
export function stopAllTargets() {
  stopOutputs(Object.keys(studioStore.get().targetStatus).filter((id) => id !== 'main'));
}

/** [방송 종료]: 모두 멈춘다 */
export function stopStream() {
  if (desktop?.engine) {
    studioStore.set({ live: { state: 'stopping' } });
    desktop.engine.stopStream();
    return;
  }
  studioStore.set({ live: { state: 'stopping' } });
  clearTimeout(noticeTimer);
  setTimeout(() => {
    clearInterval(statsTimer);
    studioStore.set({ live: { state: 'off' }, stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 }, notice: null, targetStatus: {} });
  }, 900);
}

// 웹(개발용) 흉내: 출력마다 1.5초 뒤 나가고, 하나라도 나가면 방송 중

function simStart(ids: string[]) {
  setTimeout(() => {
    const now = Date.now();
    studioStore.set((s) => ({ targetStatus: { ...s.targetStatus, ...Object.fromEntries(ids.filter((id) => s.targetStatus[id]?.state === 'starting').map((id) => [id, { state: 'live' as const, since: now }])) } }));
    if (studioStore.get().live.state === 'starting') simBegin();
  }, 1500);
}

function simStop(ids: string[]) {
  studioStore.set((s) => ({ targetStatus: { ...s.targetStatus, ...Object.fromEntries(ids.map((id) => [id, { state: 'stopping' as const }])) } }));
  setTimeout(() => {
    studioStore.set((s) => ({ targetStatus: Object.fromEntries(Object.entries(s.targetStatus).filter(([id]) => !ids.includes(id))) }));
    if (!Object.values(studioStore.get().targetStatus).some((t) => t.state !== 'off')) stopStream();
  }, 900);
}

function simBegin() {
  studioStore.set({ live: { state: 'live', since: Date.now() } });
  clearInterval(statsTimer);
  // 웹 흉내: 통계 창에 보일 그리기·압축 수치도 같이 만든다
  const sim = { frames: 0, lagged: 0, skipped: 0, per: {} as Record<string, number> };
  statsTimer = setInterval(() => {
    const st = studioStore.get();
    const target = st.stream.bitrate;
    const stats = { fps: st.stream.fps - (Math.random() < 0.1 ? 1 : 0), kbps: Math.round(target * (0.94 + Math.random() * 0.08)), cpu: Math.round(18 + Math.random() * 9), dropped: st.stats.dropped + (Math.random() < 0.03 ? 1 : 0) };
    studioStore.set({ stats });
    sim.frames += st.stream.fps;
    if (Math.random() < 0.2) sim.lagged += 1;
    if (Math.random() < 0.1) sim.skipped += 1;
    const total = sim.frames + stats.dropped;
    const live = Object.entries(st.targetStatus).filter(([, t]) => t.state === 'live');
    for (const [id] of live) sim.per[id] = (sim.per[id] ?? 0) + st.stream.fps;
    recordStats({
      ...stats,
      total,
      renderLagged: sim.lagged,
      renderTotal: sim.frames,
      renderMs: 4 + Math.round(Math.random() * 30) / 10,
      encodeSkipped: sim.skipped,
      encodeTotal: sim.frames,
      memoryMb: 820 + Math.round(Math.random() * 40),
      diskMb: 182_000,
      outputs: live.map(([id]) => {
        const t = st.stream.targets.find((x) => x.id === id);
        const kbps = t?.video.mode === 'custom' ? t.video.bitrate : target;
        return { id, kbps: Math.round(kbps * (0.95 + Math.random() * 0.05)), dropped: id === 'main' ? stats.dropped : 0, total: sim.per[id] };
      }),
    });
  }, 1000);
  // 목업: 방송 8초 뒤 끊긴 프레임이 늘어난 상황을 만들고, 에이전트가 먼저 알린다
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (studioStore.get().live.state !== 'live') return;
    studioStore.set((st) => ({
      stats: { ...st.stats, dropped: Math.max(128, st.stats.dropped) },
      notice: { id: sid('n'), title: '인터넷 끊김이 많아요', text: '최근 10초 중 3번, 보낸 화면의 5% 넘게 끊겼어요. 유선 인터넷으로 바꾸거나 비트레이트를 낮춰 보세요. (웹 화면: 흉내)', actions: ['optimize', 'bitrate'] },
    }));
  }, 8000);
}

/** 끊긴 프레임이 이 수 이상이면 경고색 */
export const DROPPED_WARN = 50;
