// 단축키. 설정 > 단축키에 같은 목록을 보여 준다.
// 글자 입력 칸에 있을 때와 안쪽 창(설정 등)이 열려 있을 때는 Ctrl+K 말고는 동작하지 않는다.
import { useEffect } from 'react';
import { api } from '../state/app';
import { toggleDock } from './Dock';
import { saveReplay } from './engine';
import { askDeleteSource } from './editor/SourceMenu';
import { duplicateSource, micChannel, nudgeSource, openSettings, openTransform, selectScene, studioStore, transition, updateChannel } from './store';

export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: '1 ~ 9', label: '장면 바꾸기 (장면 목록 순서)' },
  { keys: 'T', label: '스튜디오 모드: 편집 화면을 방송 화면으로 전환' },
  { keys: 'M', label: '마이크 음소거 / 해제' },
  { keys: '방향키', label: '선택한 소스 1px 옮기기 (Shift: 10px)' },
  { keys: 'Ctrl + D', label: '선택한 소스 복제' },
  { keys: 'Ctrl + E', label: '선택한 소스 변형 편집 (위치·회전·뒤집기·자르기)' },
  { keys: 'F2', label: '선택한 소스 이름 바꾸기' },
  { keys: 'Delete', label: '선택한 소스 삭제 (확인 후)' },
  { keys: 'Esc', label: '소스 선택 풀기 · 창 닫기' },
  { keys: 'Ctrl + K', label: 'AI 에이전트 열기 / 닫기' },
  { keys: 'Ctrl + ,', label: '설정 열기' },
  { keys: 'Ctrl + Shift + L', label: '라이브 하기 / 방송 종료 창 열기' },
  { keys: 'Ctrl + Shift + S', label: '리플레이 저장 (리플레이 버퍼가 켜져 있을 때)' },
];

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

const modalOpen = () => {
  const s = studioStore.get();
  return !!(s.settingsTab || s.widgetEditor || s.addSource || s.sourceEditor || s.goLiveOpen || s.onboarding || s.confirmDeleteId || s.contextMenu) || !!document.querySelector('[role="dialog"],[role="alertdialog"]');
};

export function useShortcuts() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'k') {
        e.preventDefault();
        return toggleDock('agent');
      }
      if (typing(e.target) || modalOpen() || e.altKey) return;
      const s = studioStore.get();
      // 편집기 화면에서만 쓰는 단축키
      const editor = s.page === 'editor';
      const sel = s.selectedSourceId;
      if (ctrl && key === ',') {
        e.preventDefault();
        return openSettings('general');
      }
      if (ctrl && e.shiftKey && key === 'l') {
        e.preventDefault();
        if (s.live.state === 'off' || s.live.state === 'live') studioStore.set({ goLiveOpen: true });
        return;
      }
      if (ctrl && e.shiftKey && key === 's') {
        e.preventDefault();
        return saveReplay();
      }
      if (ctrl && key === 'd' && editor && sel) {
        e.preventDefault();
        return void duplicateSource(sel);
      }
      if (ctrl && key === 'e' && editor && sel) {
        e.preventDefault();
        return void openTransform(sel);
      }
      if (ctrl) return;
      if (/^[1-9]$/.test(e.key) && editor) {
        const sc = s.scenes[Number(e.key) - 1];
        if (sc) selectScene(sc.id);
        return;
      }
      if (key === 't' && s.studioMode) return transition();
      if (key === 'm') {
        const mic = micChannel(s);
        if (!mic) return;
        updateChannel(mic.id, { muted: !mic.muted });
        return api.toast(mic.muted ? '마이크를 켰어요' : '마이크를 껐어요');
      }
      if (!editor || !sel) return;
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
}
