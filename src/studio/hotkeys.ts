// 단축키 목록·키 이름 다루기 (순수 함수). 실제로 누르는 건 shortcuts.ts, 바꾸는 화면은 설정 › 단축키.
// 키 이름 모양: "Ctrl+Shift+S", "M", "1", "F5", "Num1", "Ctrl+,"
// 전역 단축키(프로그램이 뒤에 있어도): Ctrl·Alt가 들어간 조합, F키, 숫자 키패드만 (글자 하나는 다른 프로그램 타자를 막으므로 안 됨)

export type HotkeyGroup = '방송' | '장면' | '소리' | '프로그램';

export interface HotkeyAction {
  id: string;
  label: string;
  group: HotkeyGroup;
  /** 기본 키 ('' = 없음) */
  def: string;
}

const NAMED: Record<string, string> = {
  Space: 'Space', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
  Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Pause: 'Pause', ScrollLock: 'ScrollLock',
  NumpadAdd: 'NumAdd', NumpadSubtract: 'NumSub', NumpadMultiply: 'NumMult', NumpadDivide: 'NumDiv', NumpadDecimal: 'NumDec',
};

/** 키보드 입력 → 키 이름. 보조 키만 눌렀거나 쓸 수 없는 키면 null */
export function comboFromEvent(e: { code: string; ctrlKey: boolean; metaKey?: boolean; altKey: boolean; shiftKey: boolean }): string | null {
  const c = e.code;
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
  else if (/^Digit\d$/.test(c)) key = c.slice(5);
  else if (/^Numpad\d$/.test(c)) key = `Num${c.slice(6)}`;
  else if (/^F([1-9]|1\d|2[0-4])$/.test(c)) key = c;
  else if (NAMED[c]) key = NAMED[c];
  if (!key) return null;
  return [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+');
}

/** 전역으로 등록할 수 있는 키인지 */
export const canBeGlobal = (combo: string) => /(^|\+)(Ctrl|Alt)\+/.test(combo) || /(^|\+)(F\d+|Num\w+)$/.test(combo);

/** 키 이름 → Electron 전역 단축키 이름 */
export function toAccelerator(combo: string) {
  return combo
    .split('+')
    .map((p) => {
      const num = /^Num(\d)$/.exec(p);
      if (num) return `num${num[1]}`;
      return { NumAdd: 'numadd', NumSub: 'numsub', NumMult: 'nummult', NumDiv: 'numdiv', NumDec: 'numdec', ',': ',' }[p] ?? p;
    })
    .join('+')
    .replace(/\+\+$/, '+Plus');
}

/** 편집기에서 고정으로 쓰는 키 (바꿀 수 없고, 다른 동작에 줄 수도 없다) */
export const FIXED_KEYS: { keys: string; label: string }[] = [
  { keys: '방향키', label: '선택한 소스 1px 옮기기 (Shift: 10px)' },
  { keys: 'Ctrl + D', label: '선택한 소스 복제' },
  { keys: 'Ctrl + E', label: '선택한 소스 변형 편집 (위치·회전·뒤집기·자르기)' },
  { keys: 'F2', label: '선택한 소스 이름 바꾸기' },
  { keys: 'Delete', label: '선택한 소스 삭제 (확인 후)' },
  { keys: 'Esc', label: '소스 선택 풀기 · 창 닫기' },
];
export const RESERVED = new Set(['Ctrl+D', 'Ctrl+E', 'F2', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z']);

/** 바꿀 수 있는 단축키 목록 (장면·믹서 채널마다 하나씩 생긴다) */
export function buildActions(scenes: { id: string; name: string }[], mixer: { id: string; name: string; kind: string }[], targets: { id: string; name: string }[] = []): HotkeyAction[] {
  return [
    { id: 'golive', label: '라이브 하기 / 방송 종료 창 열기', group: '방송', def: 'Ctrl+Shift+L' },
    { id: 'record', label: '녹화 시작 / 중지', group: '방송', def: '' },
    { id: 'replay', label: '리플레이 버퍼 켜기 / 끄기', group: '방송', def: '' },
    { id: 'replaySave', label: '리플레이 저장', group: '방송', def: 'Ctrl+Shift+S' },
    { id: 'vcam', label: '가상 카메라 켜기 / 끄기', group: '방송', def: '' },
    { id: 'away', label: '자리 비움 / 돌아오기 (장면·마이크·알림)', group: '방송', def: '' },
    { id: 'targetsStart', label: '다중 송출: 모두 시작', group: '방송', def: '' },
    { id: 'targetsStop', label: '다중 송출: 함께 송출 모두 멈춤', group: '방송', def: '' },
    ...targets.map((t) => ({ id: `target:${t.id}`, label: `함께 송출 시작 / 멈춤: ${t.name}`, group: '방송' as const, def: '' })),
    { id: 'transition', label: '스튜디오 모드: 화면 전환 (미리보기 → 프로그램)', group: '장면', def: 'T' },
    { id: 'studioMode', label: '스튜디오 모드 켜기 / 끄기', group: '장면', def: '' },
    ...scenes.map((s, i) => ({ id: `scene:${s.id}`, label: `장면 바꾸기: ${s.name}`, group: '장면' as const, def: i < 9 ? String(i + 1) : '' })),
    ...mixer.map((c) => ({ id: `mute:${c.id}`, label: `음소거 / 해제: ${c.name}`, group: '소리' as const, def: c.kind === 'mic' ? 'M' : '' })),
    { id: 'agent', label: 'AI 에이전트 열기 / 닫기', group: '프로그램', def: 'Ctrl+K' },
    { id: 'settings', label: '설정 열기', group: '프로그램', def: 'Ctrl+,' },
    { id: 'stats', label: '통계 창 열기 / 닫기', group: '프로그램', def: '' },
  ];
}

/** 지금 쓰는 키: 바꾼 값(없음 '' 포함)이 있으면 그것, 없으면 기본 키 */
export const keyOf = (a: HotkeyAction, overrides: Record<string, string>) => (a.id in overrides ? overrides[a.id] : a.def);

/** 키 → 동작 id. 같은 키가 둘이면 목록에서 앞에 있는 것 */
export function bindingMap(actions: HotkeyAction[], overrides: Record<string, string>) {
  const m = new Map<string, string>();
  for (const a of actions) {
    const k = keyOf(a, overrides);
    if (k && !m.has(k)) m.set(k, a.id);
  }
  return m;
}

/** 이 키를 이미 쓰는 다른 동작 */
export function conflictOf(actions: HotkeyAction[], overrides: Record<string, string>, id: string, combo: string) {
  return actions.find((a) => a.id !== id && keyOf(a, overrides) === combo);
}

/** 화면에 보일 키 이름 ("Ctrl+Shift+S" → "Ctrl + Shift + S") */
export const showKey = (combo: string) => (combo ? combo.replace(/\+(?=.)/g, ' + ').replace(/^Num/, '숫자패드 ').replace(/ \+ Num/, ' + 숫자패드 ') : '없음');
