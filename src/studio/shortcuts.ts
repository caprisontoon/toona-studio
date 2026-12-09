// 단축키 실행. 목록·기본 키는 hotkeys.ts, 바꾸기는 설정 › 단축키.
// - 글자 입력 칸에 있을 때와 안쪽 창(설정 등)이 열려 있을 때는 Ctrl+K(또는 에이전트에 준 키) 말고는 동작하지 않는다.
// - 전역 단축키를 켜면 Ctrl·Alt 조합·F키·숫자패드 키는 프로그램이 뒤에 있어도 동작한다 (메인 프로세스가 등록하고 알려 준다).
import { useEffect } from 'react';
import { api } from '../state/app';
import { useStore } from '../state/store';
import { desktop } from '../platform';
import { toggleDock } from './Dock';
import { outputActive, startAll, startOutputs, stopAllTargets, stopOutputs, toggleAway } from './agent';
import { targetLabel } from './streamTargets';
import { saveReplay, toggleRecording, toggleReplay, toggleVirtualCam } from './engine';
import { askDeleteSource } from './editor/SourceMenu';
import { bindingMap, buildActions, canBeGlobal, comboFromEvent, toAccelerator } from './hotkeys';
import { duplicateSource, nudgeSource, openSettings, openTransform, selectScene, studioStore, transition, updateChannel } from './store';
import { requestStudioMode } from './modes';

/** 지금 장면·믹서로 만든 단축키 목록 */
export function currentActions(s = studioStore.get()) {
  return buildActions(s.scenes, s.mixer, s.stream.targets.map((t, i) => ({ id: t.id, name: targetLabel(t, i) })));
}

/** 동작 하나 실행 */
export function runHotkey(id: string) {
  const s = studioStore.get();
  if (id.startsWith('scene:')) {
    const sc = s.scenes.find((x) => x.id === id.slice(6));
    if (sc) selectScene(sc.id);
    return;
  }
  if (id.startsWith('mute:')) {
    const ch = s.mixer.find((x) => x.id === id.slice(5));
    if (!ch) return;
    updateChannel(ch.id, { muted: !ch.muted });
    return api.toast(ch.muted ? `${ch.name} 소리를 켰어요` : `${ch.name} 소리를 껐어요`);
  }
  if (id.startsWith('target:')) {
    const tid = id.slice(7);
    if (!s.stream.targets.some((t) => t.id === tid)) return;
    if (outputActive(tid, s)) stopOutputs([tid]);
    else startOutputs({ main: false, targets: [tid] });
    return;
  }
  switch (id) {
    case 'targetsStart':
      return void startAll();
    case 'targetsStop':
      return stopAllTargets();
    case 'golive':
      if (s.live.state === 'off' || s.live.state === 'live') studioStore.set({ goLiveOpen: true });
      return;
    case 'record':
      return toggleRecording();
    case 'replay':
      return toggleReplay();
    case 'replaySave':
      return saveReplay();
    case 'vcam':
      return toggleVirtualCam();
    case 'transition':
      if (s.studioMode) transition();
      return;
    case 'studioMode':
      return void requestStudioMode(!s.studioMode);
    case 'away':
      return toggleAway();
    case 'agent':
      return toggleDock('agent');
    case 'settings':
      return openSettings('general');
    case 'stats':
      return studioStore.set({ statsOpen: !s.statsOpen });
  }
}

/** 글자를 입력하는 중인지. 볼륨 슬라이더·T바·체크박스처럼 글자를 받지 않는 칸은 빼서, 만진 뒤에도 단축키가 먹게 한다 */
const NON_TEXT = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'];
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t instanceof HTMLInputElement && !NON_TEXT.includes(t.type)));

const modalOpen = () => {
  const s = studioStore.get();
  return !!(s.settingsTab || s.widgetEditor || s.addSource || s.sourceEditor || s.goLiveOpen || s.statsOpen || s.optimizeOpen || s.onboarding || s.confirmDeleteId || s.contextMenu) || !!document.querySelector('[role="dialog"],[role="alertdialog"]');
};

/** 단축키를 바꾸는 중에는 실행하지 않는다 (설정 › 단축키의 키 받기) */
export const captureState = { on: false };

export function useShortcuts() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (captureState.on) return;
      // 키를 누르고 있을 때 되풀이되는 입력은 방향키(소스 옮기기)만 받는다: M·T·Ctrl+D가 계속 되풀이되지 않게
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const s = studioStore.get();
      const combo = comboFromEvent(e);
      const map = bindingMap(currentActions(s), s.hotkeys);
      const id = combo ? map.get(combo) : undefined;
      // 에이전트 열기는 글자를 입력하는 중에도
      if (id === 'agent') {
        e.preventDefault();
        return runHotkey(id);
      }
      if (typing(e.target) || modalOpen()) return;
      if (id) {
        e.preventDefault();
        return runHotkey(id);
      }
      // 편집기 고정 키
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const editor = s.page === 'editor';
      const sel = s.selectedSourceId;
      if (ctrl && key === 'd' && editor && sel) {
        e.preventDefault();
        return void duplicateSource(sel);
      }
      if (ctrl && key === 'e' && editor && sel) {
        e.preventDefault();
        return void openTransform(sel);
      }
      if (ctrl || e.altKey || !editor || !sel) return;
      if (e.key === 'Delete' || e.key === 'Backspace') return askDeleteSource(sel);
      if (e.key === 'F2') return studioStore.set({ renamingSourceId: sel });
      if (e.key === 'Escape') return studioStore.set({ selectedSourceId: null });
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d) {
        e.preventDefault();
        nudgeSource(sel, d[0], d[1]);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useGlobalHotkeys();
}

/** 전역 단축키: 켜져 있으면 쓸 수 있는 키를 메인 프로세스에 등록하고, 눌리면 실행한다 */
function useGlobalHotkeys() {
  const on = useStore(studioStore, (s) => s.globalHotkeys);
  const overrides = useStore(studioStore, (s) => s.hotkeys);
  const scenes = useStore(studioStore, (s) => s.scenes);
  const mixer = useStore(studioStore, (s) => s.mixer);
  const targets = useStore(studioStore, (s) => s.stream.targets);
  useEffect(() => {
    const hk = desktop?.hotkeys;
    if (!hk) return;
    // '프로그램' 묶음(에이전트·설정·통계 창 열기)은 전역으로 걸지 않는다: 다른 프로그램의 Ctrl+K 같은 키를 빼앗지 않게
    const actions = currentActions({ ...studioStore.get(), scenes, mixer });
    const appOnly = new Set(actions.filter((a) => a.group === '프로그램').map((a) => a.id));
    const list = on ? [...bindingMap(actions, overrides)].filter(([k, id]) => canBeGlobal(k) && !appOnly.has(id)).map(([k, id]) => ({ accelerator: toAccelerator(k), id })) : [];
    void hk.setGlobal(list).then((failed) => {
      if (failed.length) api.toast(`다른 프로그램이 쓰고 있어 전역으로 못 쓴 단축키: ${failed.join(', ')}`, 'error', 6000);
    });
  }, [on, overrides, scenes, mixer, targets]);
  useEffect(
    () =>
      desktop?.hotkeys?.onFire((id) => {
        if (captureState.on) return;
        // 우리 창에서 글자를 치는 중이면(숫자패드로 비트레이트 입력 등) 단축키로 쓰지 않는다
        if (document.hasFocus() && (typing(document.activeElement) || modalOpen())) return;
        runHotkey(id);
      }),
    [],
  );
}
