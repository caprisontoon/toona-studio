// 방송 에이전트 (목업): 정해진 명령만 알아듣고, 실행 계획 카드 → 승인 → 적용 → 되돌리기 흐름을 보여 준다.
// 바꾸는 일은 모두 계획 카드를 거친다 (점검 [고치기] 포함, 송출 설정만 모달). 방송 시작처럼 위험한 일은 빨강 카드.
// 다음 단계에서 이 자리를 실제 AI(도구 호출)로 바꾼다. 도구 목록 = 아래 실행 함수들 + 투네이션 서버 동작.
import { api, dataStore } from '../state/app';
import { desktop } from '../platform';
import { engineProblem, engineStore, recordStats, runOptimize } from './engine';
import { ENCODER_IDS, optimizeToSettings } from './engineSpec';
import { diagnose, planSettings, streamChanges, type SettingChange, type SettingsPatch, type SettingsPlan } from './agentSettings';
import { addRule, setSceneRules } from './donationScenes';
import { goLiveCheck, planTargets } from './streamTargets';
import { targetKeys } from './streamKey';
import { outputsBusy } from './modes';
import {
  activeScene,
  addScene,
  bitrateRange,
  makeSource,
  micChannel,
  programScene,
  selectScene,
  setRecord,
  setStudioMode,
  resLabel,
  setHighlight,
  sid,
  streamReady,
  studioStore,
  type AgentMessage,
  type PlanItem,
  type Scene,
  type StudioState,
} from './store';

type Snapshot = Pick<StudioState, 'scenes' | 'activeSceneId' | 'mixer' | 'stream' | 'record' | 'dualOutput' | 'globalHotkeys' | 'sceneRules'> & { pausedAlert: boolean; usage: boolean };
/** 적용 전 상태 (되돌리기용) */
const undoStack = new Map<string, Snapshot>();
/** 승인 대기 중인 계획의 실행 함수: 적용 뒤 요약을 돌려준다 */
type Result = { summary: string; sub?: string; after?: () => void };
const pending = new Map<string, () => Result>();

const push = (m: Omit<AgentMessage, 'id'>) => {
  const id = sid('m');
  studioStore.set((s) => ({ agent: [...s.agent, { ...m, id }] }));
  return id;
};
const patchMsg = (id: string, patch: Partial<AgentMessage>) => studioStore.set((s) => ({ agent: s.agent.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
const msg = (id: string) => studioStore.get().agent.find((x) => x.id === id);

function snapshot(id: string) {
  const s = studioStore.get();
  const d = dataStore.get();
  undoStack.set(id, {
    scenes: structuredClone(s.scenes),
    activeSceneId: s.activeSceneId,
    mixer: s.mixer.map((c) => ({ ...c })),
    stream: { ...s.stream },
    record: { ...s.record },
    dualOutput: s.dualOutput,
    globalHotkeys: s.globalHotkeys,
    sceneRules: structuredClone(s.sceneRules),
    pausedAlert: d.paused.alert,
    usage: d.usageMaster,
  });
}

export const EXAMPLES = ['롤 방송 장면 만들어 줘', '방송 전 점검해 줘', '1080p 60프레임으로 바꿔 줘', '자동 최적화 해 줘', '왜 끊기는지 봐 줘', '만 원 넘는 후원 오면 대기 화면으로 10초 바꿔 줘', '마이크 꺼 줘'];

/** 어디서든 에이전트 부르기 ([소스] 탭 아래 입력 버튼, Ctrl+K) */
export function focusAgent() {
  studioStore.set((s) => ({ dock: { open: true, tab: 'agent' }, agentFocus: s.agentFocus + 1 }));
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
  }, 700);
}

function respond(t: string) {
  if (/(롤|리그|게임).*(장면|화면|세팅)|장면.*(만들|구성)/.test(t)) return planGameScene();
  if (/점검|체크|확인해/.test(t)) return runChecks();
  if (/알림.*(멈|정지|일시|꺼)/.test(t)) return planPauseAlerts(Number(/(\d+)\s*분/.exec(t)?.[1] ?? 5));
  if (/마이크.*(꺼|음소거|뮤트)/.test(t)) return planMic(true);
  if (/마이크.*(켜|풀)/.test(t)) return planMic(false);
  if (/방송\s*시작/.test(t)) return planStartStream();
  if (/최적화/.test(t)) return void agentOptimize();
  if (/(끊김|끊겨|끊기|끊긴|버벅|렉|프레임\s*드랍|드롭)/.test(t) || /통계/.test(t)) return agentDiagnose();
  const sp = planSettings(t, settingsCtx());
  if (sp) return proposeSettings(sp);
  const m = /(.+?)\s*(장면|화면)으로/.exec(t);
  if (m) return planSwitchScene(m[1]);
  push({ role: 'agent', text: `목업이라 아직 이 명령은 처리하지 못해요. 이런 명령을 해 보세요: ${EXAMPLES.join(' · ')}` });
}

// ------------------------------------------------------------------ 계획 카드

function proposePlan(text: string, plan: { title: string; items: PlanItem[]; risk?: 'confirm'; sceneName?: string }, run: () => Result) {
  const id = push({ role: 'agent', text, plan: { ...plan, status: 'pending' } });
  pending.set(id, () => {
    snapshot(id);
    return run();
  });
  studioStore.set({ dock: { open: true, tab: 'agent' } });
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

export function cancelPlan(id: string) {
  pending.delete(id);
  const m = msg(id);
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'canceled', summary: `취소됨 · ${m.plan.title}` } });
}

export const canUndo = (id: string) => undoStack.has(id);

export function undo(id: string) {
  const snap = undoStack.get(id);
  if (!snap) return;
  undoStack.delete(id);
  const { pausedAlert, usage, ...rest } = snap;
  studioStore.set({ ...rest, programSceneId: rest.activeSceneId, selectedSourceId: null });
  setHighlight(null);
  const d = dataStore.get();
  if (d.paused.alert !== pausedAlert) api.togglePause('alert');
  if (d.usageMaster !== usage) api.setUsageMaster(usage);
  const m = msg(id);
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'undone', summary: `되돌림 · ${m.plan.title}`, sub: undefined } });
  else patchMsg(id, { undoable: false });
}

// ------------------------------------------------------------------ 명령

function planGameScene() {
  proposePlan(
    `롤 방송용 장면을 이렇게 만들까요? 지금 장면(${activeScene().name})은 그대로 두고 새 장면을 추가해요.`,
    {
      title: '새 장면 「롤 게임」',
      sceneName: '롤 게임',
      items: [
        { icon: 'game', name: '게임 캡처', desc: '화면 전체 · League of Legends', op: '추가' },
        { icon: 'webcam', name: '웹캠', desc: '오른쪽 아래 · 미니맵을 가리지 않게', op: '추가' },
        { icon: 'toonAlert', name: '통합 알림창', desc: '위쪽 가운데', op: '추가' },
        { icon: 'toonChat', name: '채팅', desc: '왼쪽 · 투명 배경', op: '추가' },
        { icon: 'toonGoal', name: '후원 목표', desc: '왼쪽 위', op: '추가' },
        { icon: 'display', name: '위젯 3개 60fps로 표시', desc: '부드러운 알림 애니메이션', op: '추가' },
      ],
    },
    () => {
      const scene: Scene = addScene('롤 게임');
      const sources = [
        makeSource('toonAlert', { x: 0.31, y: 0.06, w: 0.38, h: 0.3 }),
        makeSource('toonGoal', { x: 0.015, y: 0.03, w: 0.25, h: 0.1 }),
        makeSource('toonChat', { x: 0.015, y: 0.3, w: 0.24, h: 0.52 }),
        makeSource('webcam', { x: 0.77, y: 0.73, w: 0.2, h: 0.22 }),
        makeSource('game'),
      ];
      sources[4].locked = true;
      studioStore.set((s) => ({ scenes: s.scenes.map((x) => (x.id === scene.id ? { ...x, sources } : x)) }));
      setHighlight({ sceneId: scene.id, sourceIds: sources.map((x) => x.id), newScene: true });
      return {
        summary: '적용됨 · 새 장면 「롤 게임」',
        sub: `소스 ${sources.length}개 추가 · 방금`,
        after: () => push({ role: 'agent', text: '「롤 게임」으로 바꿨어요. 미리보기에 점선으로 표시한 게 새로 넣은 소스예요.' }),
      };
    },
  );
}

function planStartStream() {
  if (!streamReady()) {
    push({ role: 'agent', text: '유튜브 송출 설정(스트림 키)이 아직 없어요. [설정 > 송출]에서 먼저 설정해 주세요.' });
    return;
  }
  if (studioStore.get().live.state !== 'off') return push({ role: 'agent', text: '이미 방송 중이에요.' });
  proposePlan(
    '방송을 시작할까요? 시작하면 바로 시청자에게 보여서 확인을 받아요.',
    {
      title: '방송 시작',
      risk: 'confirm',
      items: [
        { icon: 'stream', name: `「${programScene().name}」 장면으로 YouTube에 송출을 시작해요`, op: '변경' },
        { icon: 'stream', name: '시작하면 시청자에게 바로 보여요', op: '변경' },
      ],
    },
    () => {
      startStream();
      return { summary: '실행됨 · 방송을 시작했어요' };
    },
  );
}

function planPauseAlerts(minutes: number) {
  if (dataStore.get().paused.alert) return push({ role: 'agent', text: '알림은 이미 일시 정지 상태예요.' });
  proposePlan(
    `알림을 ${minutes}분 동안 멈출까요? ${minutes}분 뒤 자동으로 다시 켜요.`,
    { title: `알림 ${minutes}분 일시 정지`, items: [{ icon: 'bell', name: '후원 알림 일시 정지', desc: `${minutes}분 뒤 자동으로 다시 켜요`, op: '변경' }] },
    () => {
      api.togglePause('alert');
      setTimeout(() => {
        if (dataStore.get().paused.alert) {
          api.togglePause('alert');
          push({ role: 'agent', text: '알림 일시 정지가 끝나 다시 켰어요.' });
        }
      }, minutes * 60_000);
      return { summary: `적용됨 · 알림 ${minutes}분 일시 정지`, sub: '방금' };
    },
  );
}

function planMic(muted: boolean) {
  const mic = micChannel();
  if (mic.muted === muted) return push({ role: 'agent', text: muted ? '마이크는 이미 꺼져 있어요.' : '마이크는 이미 켜져 있어요.' });
  proposePlan(
    muted ? '마이크를 끌까요? 방송에 목소리가 나가지 않아요.' : '마이크를 켤까요?',
    { title: muted ? '마이크 끄기' : '마이크 켜기', items: [{ icon: 'mic', name: mic.name, desc: mic.device, op: '변경' }] },
    () => {
      studioStore.set((s) => ({ mixer: s.mixer.map((c) => (c.id === mic.id ? { ...c, muted, volume: muted ? c.volume : Math.max(60, c.volume) } : c)) }));
      return { summary: `적용됨 · ${muted ? '마이크 끔' : '마이크 켬'}`, sub: '방금' };
    },
  );
}

function planSwitchScene(name: string) {
  const scenes = studioStore.get().scenes;
  const n = name.replace(/\s/g, '');
  const hit = scenes.find((s) => {
    const sn = s.name.replace(/\s/g, '');
    return sn.includes(n) || n.includes(sn);
  });
  if (!hit) return push({ role: 'agent', text: `「${name}」 장면을 찾지 못했어요. 있는 장면: ${scenes.map((s) => s.name).join(', ')}` });
  if (hit.id === studioStore.get().activeSceneId) return push({ role: 'agent', text: `지금 장면이 이미 「${hit.name}」이에요.` });
  proposePlan(
    `「${hit.name}」 장면으로 바꿀까요?${studioStore.get().live.state === 'live' ? ' 방송 중이라 시청자 화면도 바로 바뀌어요.' : ''}`,
    { title: `「${hit.name}」 장면으로 전환`, items: [{ icon: 'scene', name: hit.name, desc: `소스 ${hit.sources.length}개`, op: '변경' }] },
    () => {
      selectScene(hit.id);
      if (studioStore.get().studioMode) studioStore.set({ programSceneId: hit.id });
      return { summary: `적용됨 · 「${hit.name}」 장면으로 전환`, sub: '방금' };
    },
  );
}

// ------------------------------------------------------------------ 설정 대행 (agentSettings.ts)

const settingsCtx = (s = studioStore.get()) => ({ stream: s.stream, record: s.record, dualOutput: s.dualOutput, studioMode: s.studioMode, live: s.live.state !== 'off', outputs: outputsBusy(s), globalHotkeys: s.globalHotkeys, scenes: s.scenes, sceneRules: s.sceneRules });

function applySettings(patch: SettingsPatch) {
  if (patch.stream) studioStore.set((s) => ({ stream: { ...s.stream, ...patch.stream } }));
  if (patch.record) setRecord(patch.record);
  if (patch.studioMode === false) setStudioMode(false);
  if (patch.dualOutput !== undefined) studioStore.set({ dualOutput: patch.dualOutput });
  if (patch.globalHotkeys !== undefined) studioStore.set({ globalHotkeys: patch.globalHotkeys });
  if (patch.addRule) addRule(patch.addRule);
  if (patch.sceneRulesEnabled !== undefined) setSceneRules({ enabled: patch.sceneRulesEnabled });
}

const changeItems = (changes: SettingChange[]): PlanItem[] => changes.map((c) => ({ icon: c.icon, name: c.label, desc: `${c.from} → ${c.to}`, op: c.from === '없음' ? '추가' : '변경' }));

/** 바꿀 설정 계획 카드. intro가 있으면 그 말로 시작 */
function proposeSettings(p: SettingsPlan, intro?: string) {
  const notes = p.notes.join(' ');
  if (p.changes.length === 0) return push({ role: 'agent', text: [intro, notes || '바꿀 게 없어요.'].filter(Boolean).join(' ') });
  const s = studioStore.get();
  const busy = s.live.state !== 'off' || !!s.recording;
  const later = p.streamChanged && busy ? ' 방송·녹화 중이라 송출 설정은 끝난 뒤(다음 방송부터) 적용돼요.' : '';
  const title = p.changes.length === 1 ? `${p.changes[0].label} 바꾸기` : `설정 ${p.changes.length}개 바꾸기`;
  proposePlan(`${intro ?? '이렇게 바꿀까요?'}${notes ? ` ${notes}` : ''}${later}`, { title, items: changeItems(p.changes) }, () => {
    applySettings(p.patch);
    return {
      summary: `적용됨 · ${title}`,
      sub: p.changes.map((c) => `${c.label} ${c.to}`).join(' · '),
      after: p.patch.addRule || p.patch.sceneRulesEnabled !== undefined ? () => push({ role: 'agent', text: '후원 장면 규칙은 [설정 › 후원 장면 전환]에서 보고 고칠 수 있어요.' }) : undefined,
    };
  });
}

/** 자동 최적화 대행: 엔진으로 재고 → 추천값을 계획 카드로 */
async function agentOptimize() {
  const s = studioStore.get();
  if (s.live.state !== 'off' || s.recording) return push({ role: 'agent', text: '방송·녹화 중에는 자동 최적화를 할 수 없어요. 끝난 뒤에 다시 말해 주세요.' });
  push({ role: 'agent', text: '이 PC가 영상을 얼마나 빨리 압축하는지 재 볼게요. 30초~1분쯤 걸려요.' });
  studioStore.set({ agentBusy: true });
  const r = await runOptimize();
  studioStore.set({ agentBusy: false });
  if (!r.ok) return push({ role: 'agent', text: `자동 최적화를 하지 못했어요: ${r.error}` });
  const rec = optimizeToSettings(r);
  const sc = streamChanges(studioStore.get().stream, rec);
  const src = r.source === 'engine' ? `이 PC에서 잰 결과예요 (믿음 ${{ high: '높음', medium: '보통', low: '낮음' }[r.confidence]}).` : '측정을 못 해 인코더 종류로 추정했어요.';
  if (!sc.patch) return push({ role: 'agent', text: `${src} 지금 설정이 추천과 같아요. 그대로 쓰시면 돼요.` });
  proposeSettings({ changes: sc.changes, patch: { stream: sc.patch }, streamChanged: true, notes: r.warnings.slice(0, 2) }, `${src} 이렇게 바꾸면 끊김 없이 방송할 수 있어요.`);
}

/** 끊김 진단: 통계로 원인을 고르고 고칠 설정을 계획 카드로 */
function agentDiagnose() {
  const s = studioStore.get();
  const d = engineStore.get().detail;
  if (s.live.state !== 'live' || !d) {
    studioStore.set({ statsOpen: true });
    return push({ role: 'agent', text: '끊김 원인은 방송 중일 때 볼 수 있어요. 통계 창을 열어 뒀어요 — 방송을 시작하면 원인별 수치가 보여요.' });
  }
  const encoders = engineStore.get().status;
  const hw = encoders.state === 'ready' ? (['nvenc', 'qsv', 'amf'] as const).some((k) => ENCODER_IDS[k].some((id) => encoders.encoders.includes(id))) : true;
  const r = diagnose(s.stream, d, hw);
  const lines = r.causes.map((c) => `${c.name} ${c.pct.toFixed(1)}%`).join(' · ');
  if (r.bad.length === 0) return push({ role: 'agent', text: `지금은 괜찮아요. ${lines}. 1%를 넘으면 원인과 고칠 방법을 알려 드릴게요.` });
  const head = `가장 큰 원인은 「${r.bad[0].name}」이에요 (${lines}).`;
  const tips = r.tips.join(' ');
  const sc = streamChanges(s.stream, r.want);
  if (!sc.patch) return push({ role: 'agent', text: `${head} ${tips}` });
  proposeSettings({ changes: sc.changes, patch: { stream: sc.patch }, streamChanged: true, notes: tips ? [tips] : [] }, `${head} 이렇게 바꿔 볼까요?`);
}

// ------------------------------------------------------------------ 방송 전 점검

/** 점검 항목 (지금 상태 기준). 경고 항목을 위로 정렬한다 */
export function checkList(s = studioStore.get(), d: { paused: { alert: boolean }; usageMaster: boolean } = dataStore.get()) {
  const scene = activeScene(s);
  const mic = micChannel(s);
  const alert = scene.sources.find((x) => x.kind === 'toonAlert');
  const [lo, hi] = bitrateRange(s.stream);
  const brOk = s.stream.bitrate >= lo && s.stream.bitrate <= hi;
  const checks = [
    { id: 'stream', label: '유튜브 송출 설정', ok: streamReady(s.stream), detail: streamReady(s.stream) ? (s.stream.key.trim() ? '스트림 키 입력됨' : '저장된 스트림 키 사용') : '스트림 키가 없어요', fix: 'openStream' },
    { id: 'alertPause', label: '알림 일시 정지', ok: !d.paused.alert, detail: d.paused.alert ? '알림이 일시 정지된 채예요' : '정상', fix: 'alertPause' },
    { id: 'mic', label: '마이크', ok: !mic.muted && mic.volume > 20, detail: mic.muted ? '마이크가 꺼져 있어요' : mic.volume > 20 ? `볼륨 ${mic.volume}%` : `볼륨이 너무 낮아요 (${mic.volume}%)`, fix: 'mic' },
    { id: 'alertSource', label: '통합 알림창', ok: !!alert?.visible, detail: alert ? (alert.visible ? `「${scene.name}」에 있어요` : '숨겨져 있어요') : `「${scene.name}」에 알림창이 없어요`, fix: 'alertSource' },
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
  const bad = checks.filter((c) => !c.ok).length;
  push({ role: 'agent', text: bad ? `점검을 마쳤어요. ${checks.length}개 중 ${bad}개를 확인해 주세요.` : '점검을 마쳤어요. 모두 정상이에요.', checks });
  studioStore.set({ dock: { open: true, tab: 'agent' }, checksRun: true });
}

/** 점검 항목 [고치기]: 송출 설정만 모달, 나머지는 계획 카드를 거친다 */
export function fixCheck(fix: string, openStream: () => void) {
  const s = studioStore.get();
  const scene = activeScene(s);
  const done = (summary: string): Result => ({ summary, sub: '방금', after: () => setTimeout(runChecks, 300) });
  if (fix === 'openStream') return openStream();
  if (fix === 'alertPause')
    return proposePlan('알림 일시 정지를 풀까요?', { title: '알림 다시 켜기', items: [{ icon: 'bell', name: '후원 알림 일시 정지 해제', op: '변경' }] }, () => {
      if (dataStore.get().paused.alert) api.togglePause('alert');
      return done('적용됨 · 알림 다시 켬');
    });
  if (fix === 'mic') {
    const mic = micChannel(s);
    return proposePlan('마이크를 켜고 볼륨을 맞출까요?', { title: '마이크 켜기', items: [{ icon: 'mic', name: mic.name, desc: `음소거 해제 · 볼륨 ${Math.max(60, mic.volume)}%`, op: '변경' }] }, () => {
      studioStore.set((st) => ({ mixer: st.mixer.map((c) => (c.id === mic.id ? { ...c, muted: false, volume: Math.max(60, c.volume) } : c)) }));
      return done('적용됨 · 마이크 켬');
    });
  }
  if (fix === 'alertSource') {
    const alert = scene.sources.find((x) => x.kind === 'toonAlert');
    return proposePlan(
      alert ? '숨겨진 알림창을 다시 보이게 할까요?' : `「${scene.name}」에 통합 알림창을 추가할까요?`,
      { title: alert ? '알림창 보이기' : '알림창 추가', items: [{ icon: 'toonAlert', name: '통합 알림창', desc: alert ? '보이기' : '위쪽 가운데', op: alert ? '변경' : '추가' }] },
      () => {
        const src = alert ?? makeSource('toonAlert');
        studioStore.set((st) => ({ scenes: st.scenes.map((x) => (x.id !== scene.id ? x : { ...x, sources: alert ? x.sources.map((y) => (y.id === alert.id ? { ...y, visible: true } : y)) : [src, ...x.sources] })) }));
        setHighlight({ sceneId: scene.id, sourceIds: [src.id], newScene: false });
        return done(alert ? '적용됨 · 알림창 보이기' : '적용됨 · 알림창 추가');
      },
    );
  }
  if (fix === 'usage')
    return proposePlan('후원 받기를 켤까요?', { title: '후원 받기 켜기', items: [{ icon: 'heart', name: '후원 사용 전체', desc: '켜기', op: '변경' }] }, () => {
      api.setUsageMaster(true);
      return done('적용됨 · 후원 받기 켬');
    });
  if (fix === 'bitrate') {
    const [, hi] = bitrateRange(s.stream);
    return planBitrate(hi, `${resLabel(s.stream)} ${s.stream.fps}fps 권장값으로 맞출까요?`, true);
  }
}

function planBitrate(kbps: number, text: string, recheck = false) {
  const s = studioStore.get();
  proposePlan(text, { title: `비트레이트 ${kbps.toLocaleString()}kbps`, items: [{ icon: 'gauge', name: '비트레이트', desc: `${s.stream.bitrate.toLocaleString()} → ${kbps.toLocaleString()}kbps`, op: '변경' }] }, () => {
    studioStore.set((st) => ({ stream: { ...st.stream, bitrate: kbps } }));
    return { summary: `적용됨 · 비트레이트 ${kbps.toLocaleString()}kbps`, sub: '방금', after: recheck ? () => setTimeout(runChecks, 300) : undefined };
  });
}

// ------------------------------------------------------------------ 방송 중 먼저 알리기

/** [계획 만들기]: 바로 바꾸지 않고 에이전트 탭에 계획 카드를 만든다 */
export function noticeToPlan() {
  studioStore.set({ notice: null });
  const now = studioStore.get().stream.bitrate;
  planBitrate(Math.max(1500, Math.round((now * 0.75) / 500) * 500), '끊긴 프레임을 줄이려고 비트레이트를 낮추는 계획이에요. 화질은 조금 낮아지지만 끊김이 줄어요.');
}
export const dismissNotice = () => studioStore.set({ notice: null });

// ------------------------------------------------------------------ 송출
// 설치형: 방송 엔진(OBS)으로 실제 송출한다 (engine.ts → electron/obsEngine.ts). 상태는 엔진 알림으로 바뀐다.
// 웹(개발용): 엔진이 없어 흉내만 낸다.

let statsTimer: ReturnType<typeof setInterval> | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function startStream() {
  const st = studioStore.get();
  if (!streamReady() || st.live.state !== 'off') return false;
  // 시작 전 검사 (라이브 하기 창 말고 단축키·에이전트로 시작해도 같은 규칙)
  const check = goLiveCheck(planTargets(st.stream.targets, targetKeys.get(), st.dualOutput).start, { dual: st.dualOutput, bitrate: st.stream.bitrate, encoder: st.stream.encoder });
  if (check.block) {
    api.toast(check.block, 'error', 8000);
    return false;
  }
  if (desktop?.engine) {
    const problem = engineProblem();
    if (problem) {
      api.toast(problem, 'error', 6000);
      return false;
    }
    if (st.stream.method !== 'key') {
      api.toast('계정 연결 송출은 다음 단계예요. 지금은 스트림 키로 방송해 주세요.', 'error', 5000);
      return false;
    }
    const targets = startTargets();
    studioStore.set({ live: { state: 'starting' } });
    void desktop.engine.startStream({ server: st.stream.server, key: st.stream.key.trim(), encoder: st.stream.encoder, bitrate: st.stream.bitrate, targets }).then((r) => {
      if (r.ok) return;
      studioStore.set({ live: { state: 'off' } });
      api.toast(r.error, 'error', 8000);
    });
    return true;
  }
  const targets = startTargets();
  studioStore.set({ live: { state: 'starting' } });
  setTimeout(() => {
    studioStore.set({ live: { state: 'live', since: Date.now() }, targetStatus: Object.fromEntries(targets.map((t) => [t.id, { state: 'live' as const }])) });
    clearInterval(statsTimer);
    // 웹 흉내: 통계 창에 보일 그리기·압축 수치도 같이 만든다
    const sim = { frames: 0, lagged: 0, skipped: 0 };
    statsTimer = setInterval(() => {
      const st = studioStore.get();
      const target = st.stream.bitrate;
      const stats = { fps: st.stream.fps - (Math.random() < 0.1 ? 1 : 0), kbps: Math.round(target * (0.94 + Math.random() * 0.08)), cpu: Math.round(18 + Math.random() * 9), dropped: st.stats.dropped + (Math.random() < 0.03 ? 1 : 0) };
      studioStore.set({ stats });
      sim.frames += st.stream.fps;
      if (Math.random() < 0.2) sim.lagged += 1;
      if (Math.random() < 0.1) sim.skipped += 1;
      const total = sim.frames + stats.dropped;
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
        outputs: [
          { id: 'main', kbps: stats.kbps, dropped: stats.dropped, total },
          ...Object.keys(studioStore.get().targetStatus).map((id) => ({ id, kbps: Math.round(target * (0.95 + Math.random() * 0.05)), dropped: 0, total: sim.frames })),
        ],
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
  }, 1500);
  return true;
}

/** 함께 송출 대상 고르기: 보낼 수 없는 대상은 이유를 알리고 뺀다 */
function startTargets() {
  const st = studioStore.get();
  const { start, skipped } = planTargets(st.stream.targets, targetKeys.get(), st.dualOutput);
  if (skipped.length) api.toast(`함께 송출에서 뺐어요 — ${skipped.map((x) => `${x.name}: ${x.reason}`).join(' · ')}`, 'error', 8000);
  studioStore.set({ targetStatus: Object.fromEntries(start.map((t) => [t.id, { state: 'starting' as const }])) });
  return start;
}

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

/** 끊긴 프레임이 이 수 이상이면 경고색 */
export const DROPPED_WARN = 50;
