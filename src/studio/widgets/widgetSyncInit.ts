// 위젯 설정 동기화 시작 (App에서 한 번). 투네이션 서버 모드에서 로그인하면 계정 설정을 받고, 스튜디오에서 바꾸면 계정에 저장한다.
// 목업(예시 데이터로 체험)·웹(개발용)에서는 아무것도 하지 않는다 (지금처럼 이 PC에만 저장).
import { api, dataStore } from '../../state/app';
import { dataSource } from '../../lib/dataSource';
import { desktop } from '../../platform';
import { studioStore, type WidgetKind } from '../store';
import { WidgetSync } from './widgetSync';

let sync: WidgetSync | null = null;

/** 설정 창의 [다시 받기]·[다시 시도] */
export const widgetSync = {
  reload: (kind: WidgetKind) => sync?.reload(kind),
  retry: (kind: WidgetKind) => sync?.retry(kind),
  refresh: (kind: WidgetKind) => void sync?.refresh(kind),
  selectPreset: (id: string) => sync?.selectPreset(id),
  switchGroup: (idx: number) => void sync?.switchGroup(idx),
};

export function initWidgetSync(): () => void {
  const server = desktop?.server;
  if (dataSource !== 'server' || !server) return () => {};
  const s = new WidgetSync({
    call: (c) => server.call(c),
    read: (kind) => studioStore.get().widgetSettings[kind],
    write: (kind, patch) => studioStore.set((st) => ({ widgetSettings: { ...st.widgetSettings, [kind]: { ...st.widgetSettings[kind], ...patch } } })),
    notify: (m) => api.toast(m, 'error', 4000),
  });
  sync = s;

  // 로그인 상태를 따라간다 (ready = 로그인 끝)
  let ready = false;
  const onSession = () => {
    const now = dataStore.get().session.phase === 'ready';
    if (now === ready) return;
    ready = now;
    if (now)
      void server.info().then((i) => {
        if (i.loggedIn) void s.enter(i.host);
      });
    else s.leave();
  };
  const offSession = dataStore.subscribe(onSession);
  onSession();

  // 스튜디오에서 바뀐 위젯만 골라 알린다 (같은 객체면 안 바뀐 것)
  let prev = studioStore.get().widgetSettings;
  const offStudio = studioStore.subscribe(() => {
    const cur = studioStore.get().widgetSettings;
    if (cur === prev) return;
    for (const kind of Object.keys(cur) as WidgetKind[]) if (cur[kind] !== prev[kind]) s.changed(kind);
    prev = cur;
  });

  return () => {
    offSession();
    offStudio();
    s.leave();
    sync = null;
  };
}
