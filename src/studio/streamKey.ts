// 스트림 키 기억하기 (설치형 전용).
// - 켤 때 메인 프로세스에 "저장된 키가 있는지"만 묻는다. 키 자체는 화면으로 오지 않는다.
// - 기억하기가 켜져 있으면, 키를 넣고 잠시(0.8초) 멈췄을 때 메인 프로세스가 윈도우 보안 저장소로 암호화해 저장한다.
// - 송출할 때 입력한 키가 없으면 메인 프로세스가 저장된 키를 꺼내 쓴다 (electron/main.ts engine:startStream).
import { api } from '../state/app';
import { createStore } from '../state/store';
import { desktop } from '../platform';
import { studioStore } from './store';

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
