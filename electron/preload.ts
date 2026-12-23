// 렌더러에 노출하는 설치형 전용 API (window.toona). src/platform.ts의 DesktopBridge와 같은 모양이다.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const on = <T,>(channel: string, cb: (payload: T) => void) => {
  const h = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.removeListener(channel, h);
  };
};

contextBridge.exposeInMainWorld('toona', {
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximized: (cb: (on: boolean) => void) => on('window:maximized', cb),
  },
  hotkeys: {
    setGlobal: (list: unknown) => ipcRenderer.invoke('hotkeys:setGlobal', list),
    onFire: (cb: (id: string) => void) => on('hotkeys:fire', cb),
  },
  projector: {
    monitors: () => ipcRenderer.invoke('projector:monitors'),
    open: (t: unknown) => ipcRenderer.invoke('projector:open', t),
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    setLive: (live: boolean) => ipcRenderer.send('app:setLive', live),
    onConfirmClose: (cb: () => void) => on('app:confirmClose', cb),
    closeNow: () => ipcRenderer.send('app:closeNow'),
    log: (level: string, text: string) => ipcRenderer.send('app:log', level, text),
    openLogs: () => ipcRenderer.send('app:openLogs'),
    reload: () => ipcRenderer.send('app:reload'),
  },
  toonation: {
    connect: (input: string) => ipcRenderer.invoke('toonation:connect', input),
    disconnect: () => ipcRenderer.invoke('toonation:disconnect'),
    rawMessages: () => ipcRenderer.invoke('toonation:rawMessages'),
    onStatus: (cb: (s: unknown) => void) => on('toonation:status', cb),
    onDonation: (cb: (d: unknown) => void) => on('toonation:donation', cb),
  },
  server: {
    info: () => ipcRenderer.invoke('server:info'),
    configure: (host: string, wsBase: string, apiHost?: string) => ipcRenderer.invoke('server:configure', host, wsBase, apiHost),
    call: (c: unknown) => ipcRenderer.invoke('server:call', c),
    fetchText: (url: string) => ipcRenderer.invoke('server:fetchText', url),
    loginWeb: () => ipcRenderer.invoke('server:loginWeb'),
    refreshChannels: () => ipcRenderer.invoke('server:refreshChannels'),
    loginController: (url: string) => ipcRenderer.invoke('server:loginController', url),
    logout: () => ipcRenderer.invoke('server:logout'),
    connect: () => ipcRenderer.invoke('server:connect'),
    disconnect: () => ipcRenderer.invoke('server:disconnect'),
    fetch: (what: string) => ipcRenderer.invoke('server:fetch', what),
    command: (c: unknown) => ipcRenderer.invoke('server:command', c),
    exportLog: () => ipcRenderer.invoke('server:exportLog'),
    widgetProbe: () => ipcRenderer.invoke('server:widgetProbe'),
    chearProbe: () => ipcRenderer.invoke('server:chearProbe'),
    chatStart: (channels: unknown) => ipcRenderer.invoke('server:chatStart', channels),
    chatStop: () => ipcRenderer.invoke('server:chatStop'),
    onEvent: (cb: (ev: unknown) => void) => on('server:event', cb),
  },
  chear: {
    info: () => ipcRenderer.invoke('chear:info'),
    login: () => ipcRenderer.invoke('chear:login'),
    reload: () => ipcRenderer.invoke('chear:reload'),
    logout: (everything?: boolean) => ipcRenderer.invoke('chear:logout', everything),
    onInfo: (cb: (info: unknown) => void) => on('chear:info', cb),
  },
  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    dismiss: () => ipcRenderer.invoke('update:dismiss'),
    getAuto: () => ipcRenderer.invoke('update:getAuto'),
    setAuto: (on: boolean) => ipcRenderer.invoke('update:setAuto', on),
    onStatus: (cb: (s: unknown) => void) => on('update:status', cb),
  },
  // 스트림 키 기억하기: 저장·지우기·저장 여부만 (저장된 키는 화면으로 오지 않는다)
  live: {
    resumeInfo: () => ipcRenderer.invoke('live:resumeInfo'),
    resume: () => ipcRenderer.invoke('live:resume'),
    resumeDismiss: () => ipcRenderer.invoke('live:resumeDismiss'),
  },
  streamKey: {
    status: (id?: string) => ipcRenderer.invoke('streamKey:status', id),
    save: (key: string, id?: string) => ipcRenderer.invoke('streamKey:save', key, id),
    clear: (id?: string) => ipcRenderer.invoke('streamKey:clear', id),
  },
  engine: {
    status: () => ipcRenderer.invoke('engine:status'),
    sync: (snap: unknown) => ipcRenderer.send('engine:sync', snap),
    setVideo: (v: unknown) => ipcRenderer.send('engine:video', v),
    publishOverlay: (state: unknown) => ipcRenderer.send('engine:overlay', state),
    startStream: (opts: unknown) => ipcRenderer.invoke('engine:startStream', opts),
    stopStream: () => ipcRenderer.send('engine:stopStream'),
    startTargets: (opts: unknown) => ipcRenderer.invoke('engine:startTargets', opts),
    stopTargets: (ids?: string[]) => ipcRenderer.send('engine:stopTargets', ids),
    stopMain: () => ipcRenderer.send('engine:stopMain'),
    startRecording: (opts: unknown) => ipcRenderer.invoke('engine:startRecording', opts),
    startReplay: (opts: unknown) => ipcRenderer.invoke('engine:startReplay', opts),
    stopReplay: () => ipcRenderer.send('engine:stopReplay'),
    saveReplay: () => ipcRenderer.invoke('engine:saveReplay'),
    optimize: (req: unknown) => ipcRenderer.invoke('engine:optimize', req),
    startVirtualCam: () => ipcRenderer.invoke('engine:startVirtualCam'),
    stopVirtualCam: () => ipcRenderer.send('engine:stopVirtualCam'),
    pickFolder: () => ipcRenderer.invoke('engine:pickFolder'),
    stopRecording: () => ipcRenderer.send('engine:stopRecording'),
    devices: (kind: string) => ipcRenderer.invoke('engine:devices', kind),
    display: (name: string, rect: unknown, dark: boolean) => ipcRenderer.send('engine:display', name, rect, dark),
    selection: (name: string, payload: unknown) => ipcRenderer.send('engine:selection', name, payload),
    pickImage: () => ipcRenderer.invoke('engine:pickImage'),
    pickMedia: () => ipcRenderer.invoke('engine:pickMedia'),
    showFile: (file: string) => ipcRenderer.send('engine:showFile', file),
    onEvent: (cb: (ev: unknown) => void) => on('engine:event', cb),
  },
  openExternal: (url: string) => ipcRenderer.send('app:openExternal', url),
  quit: () => ipcRenderer.send('app:quit'),
});
