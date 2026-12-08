// AI 에이전트 설정 대행: 말로 한 요청 → 바꿀 설정 목록 (순수 함수, 시험: agentSettings.test.ts).
// - 바꾸기 전에 늘 계획 카드(지금 값 → 바꿀 값)를 보여 주고 승인해야 적용한다 (agent.ts).
// - 지금은 정해진 말만 알아듣는다. 실제 AI(도구 호출)로 바꿀 때 이 함수들이 도구가 된다:
//   도구 하나 = 설정 한 칸 (resolution · fps · bitrate · encoder · record.* · dualOutput · globalHotkeys · sceneRules).
import { bitrateRangeFor, ENCODER_LABEL } from './engineSpec';
import { kindMatches, RULE_KINDS, ruleSummary, type RuleKind, type SceneRule, type SceneRules } from './sceneRules';
import type { PlanItem, RecordSettings, Scene, StreamSettings } from './store';

export interface SettingsCtx {
  stream: Pick<StreamSettings, 'resolution' | 'fps' | 'bitrate' | 'encoder'>;
  record: Pick<RecordSettings, 'format' | 'quality' | 'replaySeconds' | 'splitMinutes'>;
  dualOutput: boolean;
  /** 스튜디오 모드 (가로/세로 모드와 동시에 켤 수 없다, modes.ts) */
  studioMode?: boolean;
  /** 방송 중 (가로/세로 모드는 방송 중에 못 바꾼다) */
  live?: boolean;
  /** 녹화·리플레이 버퍼·가상 카메라 중 (가로/세로 모드를 못 바꾼다) */
  outputs?: boolean;
  globalHotkeys: boolean;
  scenes: Pick<Scene, 'id' | 'name'>[];
  sceneRules: SceneRules;
}

/** 바꿀 값 묶음 (agent.ts가 그대로 studioStore에 합친다) */
export interface SettingsPatch {
  stream?: Partial<SettingsCtx['stream']>;
  record?: Partial<SettingsCtx['record']>;
  dualOutput?: boolean;
  /** 가로/세로 모드를 켜려면 스튜디오 모드를 먼저 끈다 */
  studioMode?: false;
  globalHotkeys?: boolean;
  /** 후원 장면 전환: 켜기/끄기 */
  sceneRulesEnabled?: boolean;
  /** 후원 장면 전환: 규칙 하나 더하기 (id는 적용할 때 붙인다) */
  addRule?: Omit<SceneRule, 'id'>;
}

export interface SettingChange {
  icon: PlanItem['icon'];
  label: string;
  from: string;
  to: string;
}

export interface SettingsPlan {
  changes: SettingChange[];
  patch: SettingsPatch;
  /** 송출 설정(해상도·FPS·비트레이트·인코더)이 바뀜 → 방송 중이면 다음 방송부터 */
  streamChanged: boolean;
  /** 알아들었지만 바꿀 게 없거나 더 물어볼 것 */
  notes: string[];
}

const ON = /(켜|켬|on\b|사용해|써\s*줘|쓸래|활성)/i;
const OFF = /(꺼|끄|끔|off\b|해제|그만|쓰지\s*마|비활성)/i;
const UP = /(올려|높여|늘려|키워|올리)/;
const DOWN = /(낮춰|내려|줄여|낮게|내리)/;

/** 켜기/끄기 말 (둘 다 없으면 null) */
function onOff(t: string): boolean | null {
  if (OFF.test(t)) return false;
  if (ON.test(t)) return true;
  return null;
}

/** 금액 읽기: "만 원" 10000, "5천원" 5000, "3만" 30000, "1.5만" 15000, "10,000캐시" 10000 */
export function parseCash(t: string): number | null {
  const s = t.replace(/\s+/g, '');
  let m = /(\d+(?:\.\d+)?)만(\d)천/.exec(s);
  if (m) return Math.round(Number(m[1]) * 10000 + Number(m[2]) * 1000);
  m = /(\d+(?:\.\d+)?)만/.exec(s);
  if (m) return Math.round(Number(m[1]) * 10000);
  m = /(\d+)천/.exec(s);
  if (m) return Number(m[1]) * 1000;
  if (/(^|[^\d])만원/.test(s) || /(^|[^\d])만캐시/.test(s)) return 10000;
  if (/(^|[^\d])천원/.test(s)) return 1000;
  m = /(\d[\d,]*)(원|캐시)/.exec(s);
  if (m) return Number(m[1].replace(/,/g, ''));
  return null;
}

/** 문장에 나온 장면 (이름이 가장 길게 맞는 장면) */
export function findScene(t: string, scenes: SettingsCtx['scenes']) {
  const s = t.replace(/\s+/g, '');
  let best: SettingsCtx['scenes'][number] | null = null;
  for (const sc of scenes) {
    const n = sc.name.replace(/\s+/g, '');
    if (n && s.includes(n) && (!best || n.length > best.name.replace(/\s+/g, '').length)) best = sc;
  }
  if (best) return best;
  // 이름 일부만 말한 경우: "대기 화면으로" → 「방송 대기 화면」 (말한 낱말이 들어간 장면 중 이름이 가장 짧은 것)
  const w = /(\S+)\s*(?:장면|화면)?\s*(?:으로|로)(?=\s|$)/.exec(t) ?? /(\S+)\s*(?:장면|화면)/.exec(t);
  const word = w?.[1].replace(/(으로|로)$/, '');
  if (!word || word.length < 2) return null;
  const hits = scenes.filter((sc) => sc.name.replace(/\s+/g, '').includes(word)).sort((a, b) => a.name.length - b.name.length);
  return hits[0] ?? null;
}

const KIND_WORDS: [RegExp, RuleKind][] = [
  [/음성/, 'voice'],
  [/영상/, 'video'],
  [/시그니처/, 'signature'],
  [/룰렛/, 'roulette'],
  [/미니/, 'mini'],
  [/그림/, 'drawing'],
  [/(퀘스트|투표|위시|럭키)/, 'mission'],
  [/(구독|팔로우|다른\s*플랫폼|멤버십|레이드)/, 'platform'],
  [/텍스트/, 'text'],
];

const ENC_NAME = (e: StreamSettings['encoder']) => (e === 'auto' ? '자동' : (ENCODER_LABEL[{ nvenc: 'jim_nvenc', qsv: 'obs_qsv11', amf: 'amd_amf_h264', x264: 'obs_x264' }[e]] ?? e));
const RES_NAME = (r: StreamSettings['resolution']) => (r === '1920x1080' ? '1080p' : '720p');
const QUALITY_NAME = { high: '높음', higher: '아주 높음', lossless: '무손실' } as const;

/** 설정을 바꾸는 말인지 보고 바꿀 목록을 만든다. 설정 이야기가 아니면 null */
export function planSettings(text: string, ctx: SettingsCtx): SettingsPlan | null {
  const t = text.trim();
  const plan: SettingsPlan = { changes: [], patch: {}, streamChanged: false, notes: [] };
  let touched = false;
  const st = ctx.stream;
  const next = { ...st };

  // ---- 후원 장면 전환 (먼저: "1만 원" 같은 숫자를 비트레이트로 읽지 않게)
  if (/후원/.test(t) && /(장면|화면)/.test(t)) {
    touched = true;
    if (/(규칙|전환|기능)/.test(t) && onOff(t) !== null && !/(오면|들어오면|올\s*때|하면)/.test(t)) {
      const on = onOff(t)!;
      if (on !== ctx.sceneRules.enabled) {
        plan.patch.sceneRulesEnabled = on;
        plan.changes.push({ icon: 'heart', label: '후원 장면 전환', from: ctx.sceneRules.enabled ? '켜짐' : '꺼짐', to: on ? '켜짐' : '꺼짐' });
      } else plan.notes.push(`후원 장면 전환은 이미 ${on ? '켜져' : '꺼져'} 있어요.`);
      if (on && ctx.sceneRules.rules.length === 0) plan.notes.push('아직 규칙이 없어요. 「만 원 넘는 후원 오면 축하 장면으로 10초」처럼 말해 주세요.');
    } else {
      const scene = findScene(t, ctx.scenes);
      if (!scene) {
        plan.notes.push(`어느 장면으로 바꿀까요? 있는 장면: ${ctx.scenes.map((s) => `「${s.name}」`).join(', ')}`);
      } else {
        const kind = KIND_WORDS.find(([re]) => re.test(t))?.[1] ?? 'any';
        const minCash = parseCash(t) ?? 0;
        const sec = /(\d+)\s*초/.exec(t);
        const min = /(\d+)\s*분/.exec(t.replace(/\d+\s*분마다/, ''));
        const seconds = /(계속|그대로|돌아오지)/.test(t) ? 0 : sec ? Number(sec[1]) : min ? Number(min[1]) * 60 : 10;
        const allowed = [5, 10, 15, 30, 60, 0];
        const fit = allowed.includes(seconds) ? seconds : (allowed.filter((x) => x > 0).find((x) => x >= seconds) ?? 60);
        const rule: Omit<SceneRule, 'id'> = { enabled: true, kind, minCash, sceneId: scene.id, seconds: fit };
        const dup = ctx.sceneRules.rules.find((r) => r.kind === kind && r.minCash === minCash && r.sceneId === scene.id && r.seconds === fit);
        if (dup) plan.notes.push('같은 규칙이 이미 있어요.');
        else {
          plan.patch.addRule = rule;
          plan.changes.push({ icon: 'heart', label: '후원 장면 규칙 추가', from: '없음', to: ruleSummary({ ...rule, id: '' }, scene.name) });
          if (fit !== seconds) plan.notes.push(`${seconds}초는 고를 수 없어 ${fit}초로 맞췄어요.`);
          if (!ctx.sceneRules.enabled) {
            plan.patch.sceneRulesEnabled = true;
            plan.changes.push({ icon: 'heart', label: '후원 장면 전환', from: '꺼짐', to: '켜짐' });
          }
          if (!kindMatches(kind, 'text') && kind !== 'any') plan.notes.push(`「${RULE_KINDS.find((k) => k.id === kind)?.label}」에만 바꿔요.`);
        }
      }
    }
    return plan;
  }

  // ---- 해상도
  if (/(1080|풀\s*hd|fhd)/i.test(t)) next.resolution = '1920x1080';
  else if (/720/.test(t)) next.resolution = '1280x720';
  else if (/해상도/.test(t) && DOWN.test(t)) next.resolution = '1280x720';
  else if (/해상도/.test(t) && UP.test(t)) next.resolution = '1920x1080';

  // ---- FPS
  const fpsM = /(60|30)\s*(fps|프레임|에프피에스|f\b)/i.exec(t);
  if (fpsM) next.fps = Number(fpsM[1]) as 30 | 60;
  else if (/(fps|프레임)/i.test(t) && DOWN.test(t)) next.fps = 30;
  else if (/(fps|프레임)/i.test(t) && UP.test(t)) next.fps = 60;

  // ---- 비트레이트
  if (/비트\s*레이트|비트레잇|kbps/i.test(t)) {
    touched = true;
    const [lo, hi] = bitrateRangeFor(next.resolution, next.fps);
    // 숫자는 '비트레이트' 뒤에서 읽는다 ("1080p 60프레임 비트레이트 6000"의 1080을 읽지 않게)
    const at = t.search(/비트\s*레이트|비트레잇|kbps/i);
    const s = (/kbps/i.test(t.slice(at, at + 4)) ? t.slice(0, at) : t.slice(at)).replace(/\s+/g, '');
    const k = /(\d+(?:\.\d+)?)천/.exec(s);
    const n = /(\d[\d,]{2,})/.exec(s);
    let v: number | null = k ? Math.round(Number(k[1]) * 1000) : n ? Number(n[1].replace(/,/g, '')) : null;
    if (v === null && DOWN.test(t)) {
      v = Math.max(lo, Math.round((st.bitrate - 1000) / 500) * 500);
      if (v >= st.bitrate) plan.notes.push(`지금(${st.bitrate.toLocaleString()}kbps)이 권장 범위에서 가장 낮아요. 더 낮추려면 해상도나 FPS를 낮춰 주세요.`);
    }
    if (v === null && UP.test(t)) {
      v = Math.min(hi, Math.round((st.bitrate + 1000) / 500) * 500);
      if (v <= st.bitrate) plan.notes.push(`지금(${st.bitrate.toLocaleString()}kbps)이 권장 범위에서 가장 높아요.`);
    }
    if (v !== null) {
      next.bitrate = Math.max(500, Math.min(50000, v));
      if ((next.bitrate < lo || next.bitrate > hi) && next.bitrate !== st.bitrate) plan.notes.push(`${RES_NAME(next.resolution)} ${next.fps}fps 권장 비트레이트는 ${lo.toLocaleString()}~${hi.toLocaleString()}kbps예요.`);
    } else plan.notes.push(`비트레이트를 얼마로 할까요? (지금 ${st.bitrate.toLocaleString()}kbps, 권장 ${lo.toLocaleString()}~${hi.toLocaleString()})`);
  }

  // ---- 인코더
  if (/(인코더|엔비디아|nvidia|nvenc|지포스|인텔|퀵\s*싱크|qsv|quick\s*sync|amd|라데온|amf|x264|소프트웨어)/i.test(t)) {
    touched = true;
    if (/(엔비디아|nvidia|nvenc|지포스)/i.test(t)) next.encoder = 'nvenc';
    else if (/(인텔|퀵\s*싱크|qsv|quick\s*sync)/i.test(t)) next.encoder = 'qsv';
    else if (/(amd|라데온|amf)/i.test(t)) next.encoder = 'amf';
    else if (/(x264|소프트웨어|cpu)/i.test(t)) next.encoder = 'x264';
    else if (/(자동|하드웨어)/.test(t)) next.encoder = 'auto';
  }

  const want: Partial<SettingsCtx['stream']> = {};
  for (const k of ['resolution', 'fps', 'encoder'] as const) if (next[k] !== st[k]) (want as Record<string, unknown>)[k] = next[k];
  if (next.bitrate !== st.bitrate) want.bitrate = next.bitrate;
  const sc = streamChanges(st, want);
  plan.changes.push(...sc.changes);
  if (sc.patch) {
    plan.patch.stream = sc.patch;
    plan.streamChanged = true;
  }
  if (next.resolution !== st.resolution || next.fps !== st.fps) touched = true;

  // ---- 녹화
  const rec: Partial<SettingsCtx['record']> = {};
  const fmt = /(mp4|mkv|mov|flv)/i.exec(t);
  if (fmt && /(녹화|형식|파일|으로|로)/.test(t)) rec.format = fmt[1].toLowerCase() as RecordSettings['format'];
  if (/녹화/.test(t) && /무손실/.test(t)) rec.quality = 'lossless';
  else if (/녹화/.test(t) && /(화질|품질)/.test(t) && UP.test(t)) rec.quality = 'higher';
  else if (/녹화/.test(t) && /(화질|품질)/.test(t) && DOWN.test(t)) rec.quality = 'high';
  const rp = /리플레이[^\d]*(\d+)\s*(초|분)/.exec(t);
  if (rp) rec.replaySeconds = Math.max(5, Math.min(600, Number(rp[1]) * (rp[2] === '분' ? 60 : 1)));
  const sp = /(\d+)\s*분\s*마다/.exec(t);
  if (sp && /(녹화|파일|나눠|나누)/.test(t)) rec.splitMinutes = Math.max(1, Math.min(240, Number(sp[1])));
  else if (/(파일\s*)?나누지\s*마|나누기\s*(꺼|끄)/.test(t)) rec.splitMinutes = 0;
  const r0 = ctx.record;
  const recPatch: Partial<SettingsCtx['record']> = {};
  if (rec.format && rec.format !== r0.format) {
    recPatch.format = rec.format;
    plan.changes.push({ icon: 'gauge', label: '녹화 형식', from: r0.format.toUpperCase(), to: rec.format.toUpperCase() });
  }
  if (rec.quality && rec.quality !== r0.quality) {
    recPatch.quality = rec.quality;
    plan.changes.push({ icon: 'gauge', label: '녹화 화질', from: QUALITY_NAME[r0.quality], to: QUALITY_NAME[rec.quality] });
  }
  if (rec.replaySeconds !== undefined && rec.replaySeconds !== r0.replaySeconds) {
    recPatch.replaySeconds = rec.replaySeconds;
    plan.changes.push({ icon: 'gauge', label: '리플레이 길이', from: `${r0.replaySeconds}초`, to: `${rec.replaySeconds}초` });
  }
  if (rec.splitMinutes !== undefined && rec.splitMinutes !== r0.splitMinutes) {
    recPatch.splitMinutes = rec.splitMinutes;
    const lab = (m: number) => (m ? `${m}분마다` : '나누지 않음');
    plan.changes.push({ icon: 'gauge', label: '녹화 파일 나누기', from: lab(r0.splitMinutes), to: lab(rec.splitMinutes) });
  }
  if (Object.keys(rec).length) touched = true;
  if (Object.keys(recPatch).length) plan.patch.record = recPatch;

  // ---- 가로/세로 모드
  if (/(가로\s*\/?\s*세로|세로)\s*(모드|화면|송출|방송)/.test(t) && onOff(t) !== null) {
    touched = true;
    const on = onOff(t)!;
    if (on !== ctx.dualOutput && ctx.live) plan.notes.push('방송 중에는 가로/세로 모드를 바꿀 수 없어요. 방송을 끝낸 뒤에 다시 말해 주세요.');
    else if (on !== ctx.dualOutput && ctx.outputs) plan.notes.push('녹화·리플레이 버퍼·가상 카메라를 쓰는 중에는 가로/세로 모드를 바꿀 수 없어요. 끈 뒤에 다시 말해 주세요.');
    else if (on !== ctx.dualOutput) {
      // 스튜디오 모드와 동시에 켤 수 없어서 스튜디오 모드를 먼저 끈다 (스트림랩스와 같음)
      if (on && ctx.studioMode) {
        plan.patch.studioMode = false;
        plan.changes.push({ icon: 'display', label: '스튜디오 모드', from: '켜짐', to: '꺼짐' });
      }
      plan.patch.dualOutput = on;
      plan.changes.push({ icon: 'display', label: '가로/세로 모드', from: ctx.dualOutput ? '켜짐' : '꺼짐', to: on ? '켜짐' : '꺼짐' });
    } else plan.notes.push(`가로/세로 모드는 이미 ${on ? '켜져' : '꺼져'} 있어요.`);
  }

  // ---- 전역 단축키
  if (/단축키/.test(t) && /(전역|게임\s*중|뒤에\s*있|밖에서|백그라운드)/.test(t) && onOff(t) !== null) {
    touched = true;
    const on = onOff(t)!;
    if (on !== ctx.globalHotkeys) {
      plan.patch.globalHotkeys = on;
      plan.changes.push({ icon: 'sparkle', label: '프로그램이 뒤에 있어도 단축키', from: ctx.globalHotkeys ? '켜짐' : '꺼짐', to: on ? '켜짐' : '꺼짐' });
    } else plan.notes.push(`전역 단축키는 이미 ${on ? '켜져' : '꺼져'} 있어요.`);
  }

  if (!touched && plan.changes.length === 0) return null;
  if (touched && plan.changes.length === 0 && plan.notes.length === 0) plan.notes.push('지금 설정과 같아서 바꿀 게 없어요.');
  return plan;
}

/**
 * 송출 설정 바꾸기 목록 (해상도·FPS·비트레이트·인코더). 자동 최적화·끊김 진단도 이걸로 계획을 만든다.
 * 해상도·FPS를 바꿨는데 비트레이트는 그대로면 권장 범위 안으로 맞춘다.
 */
export function streamChanges(st: SettingsCtx['stream'], want: Partial<SettingsCtx['stream']>) {
  const next = { ...st, ...want };
  if (want.bitrate === undefined && (next.resolution !== st.resolution || next.fps !== st.fps)) {
    const [lo, hi] = bitrateRangeFor(next.resolution, next.fps);
    if (next.bitrate < lo || next.bitrate > hi) next.bitrate = Math.min(hi, Math.max(lo, next.bitrate));
  }
  const changes: SettingChange[] = [];
  if (next.resolution !== st.resolution) changes.push({ icon: 'stream', label: '해상도', from: RES_NAME(st.resolution), to: RES_NAME(next.resolution) });
  if (next.fps !== st.fps) changes.push({ icon: 'stream', label: 'FPS', from: `${st.fps}`, to: `${next.fps}` });
  if (next.bitrate !== st.bitrate) changes.push({ icon: 'gauge', label: '비트레이트', from: `${st.bitrate.toLocaleString()} kbps`, to: `${next.bitrate.toLocaleString()} kbps` });
  if (next.encoder !== st.encoder) changes.push({ icon: 'stream', label: '인코더', from: ENC_NAME(st.encoder), to: ENC_NAME(next.encoder) });
  const patch: Partial<SettingsCtx['stream']> = {};
  for (const k of ['resolution', 'fps', 'bitrate', 'encoder'] as const) if (next[k] !== st[k]) (patch as Record<string, unknown>)[k] = next[k];
  return { changes, patch: Object.keys(patch).length ? patch : null };
}

/**
 * 끊김 진단: 통계(이번 방송 전체)로 가장 큰 원인을 고르고 바꿀 송출 설정을 고른다.
 * 1% 넘는 원인만 본다. 그리기 늦음은 설정으로 못 고쳐서 안내만 한다.
 */
export function diagnose(
  st: SettingsCtx['stream'],
  d: { renderLagged?: number; renderTotal?: number; encodeSkipped?: number; encodeTotal?: number; dropped: number; total: number },
  hasHardwareEncoder: boolean,
) {
  const pct = (a = 0, b = 0) => (b > 0 ? (a / b) * 100 : 0);
  const causes = [
    { id: 'render' as const, name: '그리기 늦음(장면이 무거움)', pct: pct(d.renderLagged, d.renderTotal) },
    { id: 'encode' as const, name: '압축 늦음(인코더 과부하)', pct: pct(d.encodeSkipped, (d.encodeTotal ?? 0) + (d.encodeSkipped ?? 0)) },
    { id: 'network' as const, name: '인터넷 늦음', pct: pct(d.dropped, d.total) },
  ];
  const bad = causes.filter((c) => c.pct >= 1).sort((a, b) => b.pct - a.pct);
  const want: Partial<SettingsCtx['stream']> = {};
  const tips: string[] = [];
  for (const c of bad) {
    if (c.id === 'network') {
      const [lo] = bitrateRangeFor(st.resolution, st.fps);
      want.bitrate = Math.max(Math.min(lo, st.bitrate), Math.round((st.bitrate * 0.75) / 500) * 500);
      if (want.bitrate === st.bitrate) {
        delete want.bitrate;
        tips.push('비트레이트가 이미 낮아요. 유선 인터넷을 쓰거나 해상도를 낮춰 보세요.');
      }
    }
    if (c.id === 'encode') {
      if (st.encoder === 'x264' && hasHardwareEncoder) want.encoder = 'auto';
      else if (st.fps === 60) want.fps = 30;
      else if (st.resolution === '1920x1080') want.resolution = '1280x720';
      else tips.push('이미 가장 가벼운 설정이에요. 게임 그래픽 옵션을 낮춰 보세요.');
    }
    if (c.id === 'render') tips.push('장면의 소스(웹 페이지·움직이는 위젯·고해상도 캡처)를 줄이거나 게임에 FPS 제한을 걸어 그래픽 카드에 여유를 주세요.');
  }
  return { causes, bad, want, tips };
}
