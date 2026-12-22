// 프로젝터 메뉴: 방송 화면이나 장면 하나를 다른 모니터(전체 화면) 또는 창에 크게 띄운다.
// 맨 위 메뉴 [보기 › 프로젝터](shell/MenuBar.tsx)와 장면 ⋯ 메뉴에서 연다. 웹 화면(엔진 없음)에서는 안내만 한다.
import { AppWindow, Monitor } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../state/app';
import { desktop } from '../platform';

type Monitors = { index: number; label: string }[];

export function openProjector(label: string, sceneId?: string, monitor?: number) {
  if (!desktop?.projector) return api.toast('프로젝터는 설치형 프로그램에서 쓸 수 있어요.', 'error', 4000);
  void desktop.projector.open({ label, sceneId, monitor });
}

/** 모니터 목록 (메뉴를 열 때마다 새로: 모니터를 꽂고 뺄 수 있다) */
export function useMonitors(open: boolean) {
  const [list, setList] = useState<Monitors>([]);
  useEffect(() => {
    if (open && desktop?.projector) void desktop.projector.monitors().then(setList);
  }, [open]);
  return list;
}

/** 대상 하나에 대한 프로젝터 고르기 (창 / 모니터 N 전체 화면) */
export function ProjectorItems({ label, sceneId, monitors, onPick }: { label: string; sceneId?: string; monitors: Monitors; onPick: () => void }) {
  const item = 'w-full h-8 px-3 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised';
  const pick = (monitor?: number) => () => {
    onPick();
    openProjector(label, sceneId, monitor);
  };
  return (
    <>
      <button role="menuitem" className={item} onClick={pick()}>
        <AppWindow size={14} className="text-text-secondary" /> 창으로 띄우기
      </button>
      {monitors.map((m) => (
        <button key={m.index} role="menuitem" className={item} onClick={pick(m.index)}>
          <Monitor size={14} className="text-text-secondary" /> <span className="truncate">{m.label} 전체 화면</span>
        </button>
      ))}
    </>
  );
}
