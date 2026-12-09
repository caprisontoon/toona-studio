// 에이전트 문제 해결 (순수 함수, 시험: agentBrain.test.ts).
// "소리가 안 나가요"처럼 크리에이터가 자주 막히는 상황마다 지금 상태를 살펴보고(찾은 것),
// 고칠 수 있는 건 한 번에 고치는 계획(fix)으로, 설정으로 못 고치는 건 해 볼 일(tips)로 알려 준다.
import { defaultMonitor } from './engineSpec';
import type { AudioChannel, PlanItem, Scene, SourceKind, StudioSource } from './store';

export type HelpTopic = 'noSound' | 'micQuiet' | 'micNoise' | 'echo' | 'blackScreen' | 'noAlert' | 'noWebcam' | 'noChat';

export const HELP_TOPICS: { id: HelpTopic; label: string; ask: string; re: RegExp }[] = [
  { id: 'echo', label: '소리가 두 번 들려요', ask: '소리가 두 번 들려요', re: /(소리|목소리|마이크|음성|오디오|노래|음악).*(두\s*번|겹쳐|울려)|에코|하울링|메아리/ },
  { id: 'micNoise', label: '잡음·키보드 소리가 들려요', ask: '마이크 잡음이 들어가요', re: /(잡음|노이즈|키보드|타자|지직|치직|숨소리|팬\s*소리|바람\s*소리)/ },
  { id: 'micQuiet', label: '마이크 소리가 작아요', ask: '마이크 소리가 작아요', re: /(목소리|마이크|내\s*소리).*(작|조그|모기|낮)/ },
  { id: 'noSound', label: '방송에 소리가 안 나가요', ask: '방송에 소리가 안 나가요', re: /(소리|음성|오디오|사운드|목소리).*(안\s*나|안\s*들|없|안\s*돼|안\s*되|먹통)|무음/ },
  { id: 'noAlert', label: '후원 알림이 안 떠요', ask: '후원 알림이 안 떠요', re: /(알림|후원|도네).*(안\s*떠|안\s*나|안\s*보|안\s*와|안\s*돼|안\s*되|없)/ },
  { id: 'noChat', label: '채팅이 안 보여요', ask: '채팅이 안 보여요', re: /채팅.*(안\s*보|안\s*떠|안\s*나|없|안\s*돼|안\s*되)/ },
  { id: 'noWebcam', label: '웹캠이 안 나와요', ask: '웹캠이 안 나와요', re: /(웹캠|캠|카메라|얼굴).*(안\s*나|안\s*보|검게|검은|검정|까맣|안\s*돼|안\s*되|없)/ },
  { id: 'blackScreen', label: '방송 화면이 검게 나와요', ask: '방송 화면이 검게 나와요', re: /(화면|게임|영상|방송).*(검게|검은|검정|까맣|까매|안\s*나|안\s*보|안\s*잡|멈춰|안\s*돼|안\s*되)|블랙\s*스크린/ },
];

/** 말에서 문제 고르기 (아니면 null). 앞에 있는 것부터 (두 번 들림 → 잡음 → 마이크 작음 → 소리 없음 …) */
export function findHelpTopic(t: string): HelpTopic | null {
  // 알림·후원 소리가 안 나요 → 알림 문제 (위젯 소리 채널까지 본다)
  if (/(알림|후원|도네)/.test(t) && /(소리|음성|사운드).*(안\s*나|안\s*들|없|안\s*돼|안\s*되)/.test(t)) return 'noAlert';
  // "마이크 볼륨 낮춰 줘"처럼 바꿔 달라는 말은 문제가 아니라 설정 → 마이크 작음으로 읽지 않는다
  const command = /(낮춰|줄여|작게\s*해|크게\s*해|키워|높여|올려)/.test(t);
  return HELP_TOPICS.find((h) => !(command && h.id === 'micQuiet') && h.re.test(t))?.id ?? null;
}

export interface HelpCtx {
  mixer: AudioChannel[];
  /** 방송에 나가는 장면 */
  scene: Scene;
  /** 방송 중 */
  live: boolean;
  alertsPaused: boolean;
  usageMaster: boolean;
  /** 투네이션에 로그인됨 (후원을 받을 수 있음) */
  loggedIn: boolean;
}

/** 고치기 계획: 적용은 agent.ts가 그대로 store에 합친다 */
export interface HelpFix {
  items: PlanItem[];
  mixer?: Record<string, Partial<AudioChannel>>;
  /** 장면 안 소스 바꾸기 (보이기 등) */
  sources?: Record<string, Partial<StudioSource>>;
  /** 장면에 새로 넣을 소스 */
  add?: SourceKind[];
  /** 채널에 붙일 소리 필터 */
  filters?: { channelId: string; types: ('noiseSuppress' | 'noiseGate' | 'compressor')[] }[];
  resumeAlerts?: boolean;
  usageOn?: boolean;
}

export interface HelpFinding {
  ok: boolean;
  label: string;
  detail: string;
}

export interface HelpResult {
  topic: HelpTopic;
  title: string;
  findings: HelpFinding[];
  fix: HelpFix | null;
  /** 설정으로 못 고치는 것: 해 볼 일 */
  tips: string[];
}

const mon = (c: AudioChannel) => c.monitor ?? defaultMonitor(c.kind);
const visibleOf = (scene: Scene, kinds: SourceKind[]) => scene.sources.filter((s) => kinds.includes(s.kind));

function addFix(fix: HelpFix, item: PlanItem) {
  fix.items.push(item);
}

/** 문제 하나를 살펴본다 */
export function troubleshoot(topic: HelpTopic, ctx: HelpCtx): HelpResult {
  const title = HELP_TOPICS.find((h) => h.id === topic)!.label;
  const findings: HelpFinding[] = [];
  const tips: string[] = [];
  const fix: HelpFix = { items: [] };
  const mixPatch = (c: AudioChannel, p: Partial<AudioChannel>) => (fix.mixer = { ...fix.mixer, [c.id]: { ...fix.mixer?.[c.id], ...p } });
  const mic = ctx.mixer.find((c) => c.kind === 'mic');
  const desk = ctx.mixer.find((c) => c.kind === 'desktop');
  const alertCh = ctx.mixer.find((c) => c.kind === 'alert');

  const channelCheck = (c: AudioChannel | undefined, label: string, min = 20) => {
    if (!c) return findings.push({ ok: false, label, detail: '소리 채널이 없어요' });
    if (c.muted) {
      findings.push({ ok: false, label, detail: '음소거돼 있어요' });
      mixPatch(c, { muted: false, volume: Math.max(min * 3, c.volume) });
      addFix(fix, { icon: 'mic', name: c.name, desc: `음소거 해제 · 볼륨 ${Math.max(min * 3, c.volume)}%`, op: '변경' });
    } else if (c.volume < min) {
      findings.push({ ok: false, label, detail: `볼륨이 너무 낮아요 (${c.volume}%)` });
      mixPatch(c, { volume: 70 });
      addFix(fix, { icon: 'mic', name: c.name, desc: `볼륨 ${c.volume}% → 70%`, op: '변경' });
    } else findings.push({ ok: true, label, detail: `켜져 있어요 · 볼륨 ${c.volume}%` });
  };

  const sourceCheck = (kinds: SourceKind[], label: string, addKind: SourceKind | null) => {
    const list = visibleOf(ctx.scene, kinds);
    if (list.length === 0) {
      findings.push({ ok: false, label, detail: `「${ctx.scene.name}」 장면에 없어요` });
      if (addKind) {
        fix.add = [...(fix.add ?? []), addKind];
        addFix(fix, { icon: addKind, name: label, desc: `「${ctx.scene.name}」에 추가`, op: '추가' });
      }
      return null;
    }
    const hidden = list.filter((s) => !s.visible);
    if (hidden.length === list.length) {
      findings.push({ ok: false, label, detail: '숨겨져 있어요 (눈 아이콘이 꺼짐)' });
      fix.sources = { ...fix.sources, [hidden[0].id]: { visible: true } };
      addFix(fix, { icon: hidden[0].kind, name: hidden[0].name, desc: '보이기', op: '변경' });
      return hidden[0];
    }
    findings.push({ ok: true, label, detail: `「${ctx.scene.name}」에 보여요` });
    return list.find((s) => s.visible)!;
  };

  switch (topic) {
    case 'noSound':
      channelCheck(mic, '마이크');
      channelCheck(desk, '데스크톱 소리 (게임·음악)');
      if (ctx.mixer.every((c) => c.muted)) tips.push('모든 소리 채널이 꺼져 있었어요. 단축키(M)로 마이크를 끄고 켤 수 있어요.');
      tips.push('그래도 안 들리면 믹서의 ⚙ › 장치에서 쓰는 마이크·스피커를 골랐는지 봐 주세요.');
      tips.push('윈도우 설정 › 개인 정보 › 마이크에서 "앱이 마이크에 접근" 이 켜져 있어야 해요.');
      break;
    case 'micQuiet':
      if (!mic) {
        findings.push({ ok: false, label: '마이크', detail: '소리 채널이 없어요' });
        break;
      }
      if (mic.muted || mic.volume < 60) {
        findings.push({ ok: false, label: '마이크 볼륨', detail: mic.muted ? '음소거돼 있어요' : `${mic.volume}%로 낮아요` });
        mixPatch(mic, { muted: false, volume: 85 });
        addFix(fix, { icon: 'mic', name: mic.name, desc: `볼륨 ${mic.muted ? '음소거' : `${mic.volume}%`} → 85%`, op: '변경' });
      } else findings.push({ ok: true, label: '마이크 볼륨', detail: `${mic.volume}%` });
      if (!(mic.filters ?? []).some((f) => f.type === 'compressor' || f.type === 'gain')) {
        findings.push({ ok: false, label: '목소리 크기 고르게', detail: '컴프레서가 없어요 (작은 소리를 키우고 큰 소리를 눌러 줘요)' });
        fix.filters = [{ channelId: mic.id, types: ['compressor'] }];
        addFix(fix, { icon: 'mic', name: '컴프레서', desc: `${mic.name}에 붙이기`, op: '추가' });
      } else findings.push({ ok: true, label: '목소리 크기 고르게', detail: '컴프레서·증폭이 있어요' });
      tips.push('마이크를 입에서 주먹 하나 거리(10~15cm)에 두면 가장 또렷해요.');
      break;
    case 'micNoise': {
      if (!mic) {
        findings.push({ ok: false, label: '마이크', detail: '소리 채널이 없어요' });
        break;
      }
      const has = new Set((mic.filters ?? []).map((f) => f.type));
      const want: ('noiseSuppress' | 'noiseGate')[] = [];
      if (has.has('noiseSuppress')) findings.push({ ok: true, label: '잡음 제거', detail: '켜져 있어요' });
      else {
        findings.push({ ok: false, label: '잡음 제거', detail: '없어요 (팬·에어컨 같은 계속 나는 소리를 줄여요)' });
        want.push('noiseSuppress');
        addFix(fix, { icon: 'mic', name: '잡음 제거', desc: `${mic.name}에 붙이기`, op: '추가' });
      }
      if (has.has('noiseGate')) findings.push({ ok: true, label: '노이즈 게이트', detail: '켜져 있어요' });
      else {
        findings.push({ ok: false, label: '노이즈 게이트', detail: '없어요 (말하지 않을 때 키보드·숨소리를 막아요)' });
        want.push('noiseGate');
        addFix(fix, { icon: 'mic', name: '노이즈 게이트', desc: `${mic.name}에 붙이기`, op: '추가' });
      }
      if (want.length) fix.filters = [{ channelId: mic.id, types: want }];
      tips.push('키보드 소리가 계속 들리면 믹서 ⚙ › 필터에서 노이즈 게이트의 "열림 기준"을 조금 올려 보세요.');
      break;
    }
    case 'echo': {
      const doubled = ctx.mixer.filter((c) => c.kind !== 'alert' && mon(c) !== 'off');
      if (doubled.length === 0) findings.push({ ok: true, label: '모니터링', detail: '내 소리를 스피커로 다시 내보내는 채널이 없어요' });
      for (const c of doubled) {
        findings.push({ ok: false, label: `${c.name} 모니터링`, detail: '켜져 있어요 → 스피커로 나온 소리를 데스크톱 소리가 한 번 더 담아요' });
        mixPatch(c, { monitor: 'off' });
        addFix(fix, { icon: 'mic', name: c.name, desc: '모니터링 끄기', op: '변경' });
      }
      const apps = ctx.mixer.filter((c) => c.kind === 'app' && !c.muted);
      if (apps.length && desk && !desk.muted) {
        findings.push({ ok: false, label: '프로그램 소리 + 데스크톱 소리', detail: `${apps.map((a) => a.name).join(', ')} 소리가 데스크톱 소리에도 들어가 두 번 나가요` });
        tips.push('프로그램 소리를 따로 받는다면 데스크톱 소리를 끄거나, 프로그램 소리 채널을 지워 주세요.');
      }
      tips.push('스피커 대신 헤드폰을 쓰면 마이크가 스피커 소리를 다시 담지 않아요.');
      break;
    }
    case 'blackScreen': {
      const visible = ctx.scene.sources.filter((s) => s.visible);
      if (ctx.scene.sources.length === 0) {
        findings.push({ ok: false, label: '장면', detail: `「${ctx.scene.name}」 장면이 비어 있어요` });
        fix.add = ['display'];
        addFix(fix, { icon: 'display', name: '화면 캡처', desc: `「${ctx.scene.name}」에 추가 · 모니터 전체`, op: '추가' });
      } else if (visible.length === 0) {
        findings.push({ ok: false, label: '장면', detail: '소스가 모두 숨겨져 있어요' });
        fix.sources = Object.fromEntries(ctx.scene.sources.map((s) => [s.id, { visible: true }]));
        addFix(fix, { icon: 'scene', name: ctx.scene.name, desc: `소스 ${ctx.scene.sources.length}개 모두 보이기`, op: '변경' });
      } else findings.push({ ok: true, label: '장면', detail: `보이는 소스 ${visible.length}개` });
      const cap = sourceCheck(['game', 'display', 'window'], '게임·화면 캡처', null);
      if (cap?.kind === 'game') tips.push('게임 캡처가 검게 나오면 게임을 "창 모드"나 "전체 창 모드"로 바꾸거나, 투네이션 스튜디오를 관리자 권한으로 켜 보세요.');
      if (cap?.kind === 'display') tips.push('노트북이면 윈도우 설정 › 디스플레이 › 그래픽에서 투네이션 스튜디오를 "절전(내장 그래픽)"으로 바꿔 보세요.');
      if (cap?.kind === 'window') tips.push('창 캡처는 최소화한 창을 잡지 못해요. 그 창을 열어 두세요.');
      if (!cap) tips.push('게임은 [소스 추가 › 게임 캡처], 모니터는 [화면 캡처]로 넣어요.');
      break;
    }
    case 'noAlert': {
      if (!ctx.loggedIn) findings.push({ ok: false, label: '투네이션 로그인', detail: '로그인하지 않아 후원을 받을 수 없어요 (오른쪽 위에서 로그인)' });
      else findings.push({ ok: true, label: '투네이션 로그인', detail: '연결돼 있어요' });
      if (ctx.alertsPaused) {
        findings.push({ ok: false, label: '알림 일시 정지', detail: '알림이 멈춰 있어요 (후원은 쌓여 있다가 풀면 나와요)' });
        fix.resumeAlerts = true;
        addFix(fix, { icon: 'bell', name: '알림 일시 정지 해제', op: '변경' });
      } else findings.push({ ok: true, label: '알림 일시 정지', detail: '아니에요' });
      if (!ctx.usageMaster) {
        findings.push({ ok: false, label: '후원 받기', detail: '후원 사용이 전체 꺼져 있어요' });
        fix.usageOn = true;
        addFix(fix, { icon: 'heart', name: '후원 사용 전체', desc: '켜기', op: '변경' });
      } else findings.push({ ok: true, label: '후원 받기', detail: '켜져 있어요' });
      sourceCheck(['toonAlert'], '통합 알림창', 'toonAlert');
      if (alertCh?.muted) {
        findings.push({ ok: false, label: '알림 소리', detail: '위젯 소리 채널이 음소거돼 있어요 (알림은 떠도 소리가 안 나요)' });
        mixPatch(alertCh, { muted: false });
        addFix(fix, { icon: 'bell', name: alertCh.name, desc: '음소거 해제', op: '변경' });
      }
      tips.push('알림창 위치가 화면 밖이면 안 보여요. 미리보기에서 알림창을 눌러 위치를 확인해 보세요.');
      break;
    }
    case 'noChat':
      sourceCheck(['toonChat'], '채팅 위젯', 'toonChat');
      if (!ctx.loggedIn) findings.push({ ok: false, label: '투네이션 로그인', detail: '로그인해야 방송 채팅을 받아요' });
      tips.push('채팅은 투네이션에 연결한 플랫폼(유튜브·치지직 등)의 채팅을 보여 줘요. 투네이션 웹 › 연동 설정을 확인해 보세요.');
      break;
    case 'noWebcam': {
      const cam = sourceCheck(['webcam'], '웹캠', 'webcam');
      if (cam) tips.push('웹캠은 한 번에 한 프로그램만 쓸 수 있어요. 줌·디스코드·카카오톡처럼 카메라를 쓰는 프로그램을 꺼 보세요.');
      tips.push('웹캠을 눌러 ⚙ 속성에서 장치를 다시 골라 보세요. USB를 뺐다 꽂으면 다시 잡혀요.');
      break;
    }
  }
  return { topic, title, findings: findings.sort((a, b) => Number(a.ok) - Number(b.ok)), fix: fix.items.length ? fix : null, tips };
}
