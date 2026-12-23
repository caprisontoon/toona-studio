// 스트림 키 기억하기 (설치형 전용).
// - 켤 때 메인 프로세스에 "저장된 키가 있는지"만 묻는다. 키 자체는 화면으로 오지 않는다.
// - 기억하기가 켜져 있으면, 키를 넣고 잠시(0.8초) 멈췄을 때 메인 프로세스가 윈도우 보안 저장소로 암호화해 저장한다.
// - 송출할 때 입력한 키가 없으면 메인 프로세스가 저장된 키를 꺼내 쓴다 (electron/main.ts engine:startStream).
import { api } from '../state/app';
import { createStore } from '../state/store';
import { desktop } from '../platform';
import { sid, studioStore } from './store';
import { MAX_TARGETS, minKeyLength, moveTarget, newTarget, type StreamTarget } from './streamTargets';

/** 이 PC에서 기억하기를 쓸 수 있는지 (설치형 + 암호화 가능) */
export const streamKeyStore = createStore<{ available: boolean }>({ available: false });

export const canRememberKey = !!desktop?.streamKey;

let started = false;
export function initStreamKey() {
  const sk = desktop?.streamKey;
  if (!sk || started) return;
  started = true;
  void sk.status().then((st) => {
    streamKeyStore.set({ available: st.available });
    setKeySaved(st.saved);
  });
  // 함께 송출 대상마다 기억해 둔 키가 있는지
  for (const t of studioStore.get().stream.targets.filter((x) => !x.chear)) void sk.status(t.id).then((st) => st.saved && patchTarget(t.id, { keySaved: true }));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastKey = '';
  studioStore.subscribe(() => {
    const s = studioStore.get().stream;
    if (s.key === lastKey) return;
    lastKey = s.key;
    clearTimeout(timer);
    const key = s.key.trim();
    if (!s.rememberKey || key.length < 8 || !streamKeyStore.get().available) return;
    timer = setTimeout(() => {
      // 그사이 키가 바뀌었거나 기억하기를 껐으면 저장하지 않는다
      const now = studioStore.get().stream;
      if (now.key.trim() !== key || !now.rememberKey) return;
      void sk.save(key).then((r) => {
        if (r.ok) setKeySaved(true);
        else api.toast(r.error, 'error', 5000);
      });
    }, 800);
  });
}

function setKeySaved(keySaved: boolean) {
  const s = studioStore.get();
  if (s.stream.keySaved !== keySaved) studioStore.set({ stream: { ...s.stream, keySaved } });
}

/** 기억하기 켜기/끄기. 끄면 저장된 키를 지운다 (지금 입력한 키는 이번 실행 동안 그대로) */
export function setRememberKey(on: boolean) {
  const s = studioStore.get();
  studioStore.set({ stream: { ...s.stream, rememberKey: on } });
  const sk = desktop?.streamKey;
  if (!sk) return;
  if (!on) {
    void sk.clear().then(() => setKeySaved(false));
    for (const t of s.stream.targets) if (t.keySaved && !t.chear) forgetTargetKey(t.id);
    return;
  }
  const key = s.stream.key.trim();
  if (key.length >= 8 && streamKeyStore.get().available)
    void sk.save(key).then((r) => {
      if (r.ok) setKeySaved(true);
    });
}

/** 저장된 키 지우기 (입력한 키도 비운다) */
export function forgetStreamKey() {
  const s = studioStore.get();
  studioStore.set({ stream: { ...s.stream, key: '', keySaved: false } });
  void desktop?.streamKey.clear();
  api.toast('저장된 스트림 키를 지웠어요');
}

// ------------------------------------------------------------------ 함께 송출 대상

/** 함께 송출 대상에 입력한 키 (대상 id → 키). 메모리에만 두고 저장하지 않는다 */
export const targetKeys = createStore<Record<string, string>>({});

const patchTarget = (id: string, patch: Partial<StreamTarget>) =>
  studioStore.set((s) => ({ stream: { ...s.stream, targets: s.stream.targets.map((t) => (t.id === id ? { ...t, ...patch } : t)) } }));

export function addTarget() {
  const s = studioStore.get();
  if (s.stream.targets.length >= MAX_TARGETS) return;
  const t: StreamTarget = newTarget(sid('t'), s.dualOutput ? 'vertical' : 'horizontal');
  studioStore.set({ stream: { ...s.stream, targets: [...s.stream.targets, t] } });
}

export const updateTarget = (id: string, patch: Partial<Omit<StreamTarget, 'id' | 'keySaved'>>) => patchTarget(id, patch);

/** 대상 지우기: 기억해 둔 키도 지운다 */
export function removeTarget(id: string) {
  studioStore.set((s) => ({ stream: { ...s.stream, targets: s.stream.targets.filter((t) => t.id !== id) } }));
  targetKeys.set((k) => {
    const next = { ...k };
    delete next[id];
    return next;
  });
  void desktop?.streamKey.clear(id);
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** 대상 키 입력: 기억하기가 켜져 있으면 잠시 멈췄을 때 암호화해 저장 */
export function setTargetKey(id: string, key: string) {
  targetKeys.set((k) => ({ ...k, [id]: key }));
  const sk = desktop?.streamKey;
  clearTimeout(saveTimers.get(id));
  const k = key.trim();
  const proto = studioStore.get().stream.targets.find((t) => t.id === id)?.protocol ?? 'rtmp';
  if (!sk || !studioStore.get().stream.rememberKey || k.length < minKeyLength(proto) || !streamKeyStore.get().available) return;
  saveTimers.set(
    id,
    setTimeout(() => {
      if ((targetKeys.get()[id] ?? '').trim() !== k || !studioStore.get().stream.rememberKey) return;
      void sk.save(k, id).then((r) => {
        if (r.ok) patchTarget(id, { keySaved: true });
        else api.toast(r.error, 'error', 5000);
      });
    }, 800),
  );
}

/** 대상 순서 바꾸기 */
export const shiftTarget = (id: string, dir: -1 | 1) => studioStore.set((s) => ({ stream: { ...s.stream, targets: moveTarget(s.stream.targets, id, dir) } }));

/** 가져온 대상 더하기 (최대 개수까지). 더한 수 */
export function appendTargets(list: StreamTarget[]) {
  const s = studioStore.get();
  const room = Math.max(0, MAX_TARGETS - s.stream.targets.length);
  const add = list.slice(0, room);
  if (add.length) studioStore.set({ stream: { ...s.stream, targets: [...s.stream.targets, ...add] } });
  return add.length;
}

/** 대상에 기억해 둔 키 지우기 */
export function forgetTargetKey(id: string) {
  setTargetKey(id, '');
  patchTarget(id, { keySaved: false });
  void desktop?.streamKey.clear(id);
}
