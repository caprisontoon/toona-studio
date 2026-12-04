// 메인 프로세스 쪽 방송 엔진 창구. 엔진(ObsEngine)은 별도 프로세스(engineHost.ts)에서 돌고, 여기서 메시지로 부린다.
// - 엔진 프로세스가 죽으면 상태를 오류로 바꾸고 송출·녹화를 꺼진 상태로 알린다 (앱은 계속 쓸 수 있다).
// - 끌 때는 엔진에 정리를 맡기고, 몇 초 안에 안 끝나면 프로세스를 끊는다.
import { utilityProcess, type BrowserWindow, type UtilityProcess } from 'electron';
import type { EnginePaths } from './obsEngine';
import type { DeviceKind, DeviceList, DisplayRect, EngineEvent, EngineSnapshot, EngineStatus, OutputState, StreamStart, VideoConfig } from '../src/studio/engineSpec';

type Result = { ok: true } | { ok: false; error: string };

export class EngineClient {
  private child: UtilityProcess | null = null;
  private status: EngineStatus = { state: 'starting' };
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private stream: OutputState = 'off';
  private recording: OutputState = 'off';
  private quitting = false;

  constructor(
    private readonly emit: (ev: EngineEvent) => void,
    /** 켤 때 부른다 (app.getPath는 앱 준비 뒤에 부르는 게 안전) */
    private readonly paths: () => EnginePaths,
    /** engineHost.ts를 묶은 파일 (dist-electron/engine-host.cjs) */
    private readonly hostScript: string,
  ) {}

  getStatus() {
    return this.status;
  }

  isBusy() {
    return this.stream !== 'off' || this.recording !== 'off';
  }

  start(overlayBase: string, video: VideoConfig) {
    if (this.child) return;
    const child = utilityProcess.fork(this.hostScript, [], { serviceName: 'toona-engine', stdio: 'inherit' });
    this.child = child;
    child.on('message', (m: { type: string; event?: EngineEvent; id?: number; result?: unknown; error?: string }) => {
      if (m.type === 'event' && m.event) this.onEvent(m.event);
      else if (m.type === 'reply' && m.id !== undefined) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.error !== undefined) p.reject(new Error(m.error));
        else p.resolve(m.result);
      }
    });
    child.on('exit', (code) => {
      this.child = null;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('방송 엔진이 멈췄어요.'));
      }
      this.pending.clear();
      if (this.quitting) return;
      // 송출·녹화 중이었다면 꺼진 것으로 알린다
      if (this.stream !== 'off') this.onEvent({ type: 'stream', state: 'off', error: '방송 엔진이 멈춰 송출이 끊겼어요. 프로그램을 다시 켜 주세요.' });
      if (this.recording !== 'off') this.onEvent({ type: 'recording', state: 'off', error: '방송 엔진이 멈춰 녹화가 끊겼어요.' });
      this.onEvent({ type: 'status', status: { state: 'error', message: `방송 엔진이 멈췄어요 (코드 ${code}). 프로그램을 다시 켜 주세요.` } });
    });
    child.postMessage({ type: 'init', paths: this.paths() });
    this.send('start', [overlayBase, video]);
  }

  private onEvent(ev: EngineEvent) {
    if (ev.type === 'status') this.status = ev.status;
    else if (ev.type === 'stream') this.stream = ev.state;
    else if (ev.type === 'recording') this.recording = ev.state;
    this.emit(ev);
  }

  /** 답을 기다리지 않는 호출 */
  private send(method: string, args: unknown[] = []) {
    this.child?.postMessage({ type: 'call', method, args });
  }

  /** 답을 기다리는 호출 */
  private call<T>(method: string, args: unknown[] = [], timeoutMs = 15_000): Promise<T> {
    const child = this.child;
    if (!child) return Promise.reject(new Error('방송 엔진이 켜져 있지 않아요.'));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('방송 엔진이 응답하지 않아요.'));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.postMessage({ type: 'call', id, method, args });
    });
  }

  private async result(method: string, args: unknown[]): Promise<Result> {
    try {
      return await this.call<Result>(method, args);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  sync(snap: EngineSnapshot) {
    this.send('sync', [snap]);
  }

  setVideo(v: VideoConfig) {
    this.send('setVideo', [v]);
  }

  /** 스트림 키는 메시지로 엔진 프로세스 메모리에만 넘어가고 저장·기록하지 않는다 */
  startStream(opts: StreamStart) {
    return this.result('startStream', [opts]);
  }

  stopStream() {
    this.send('stopStream');
  }

  startRecording(encoder: StreamStart['encoder']) {
    return this.result('startRecording', [encoder]);
  }

  stopRecording() {
    this.send('stopRecording');
  }

  async listDevices(kind: DeviceKind): Promise<DeviceList> {
    try {
      return await this.call<DeviceList>('listDevices', [kind]);
    } catch {
      return { items: [] };
    }
  }

  showDisplay(win: BrowserWindow, name: 'main' | 'edit', rect: DisplayRect, dark: boolean) {
    this.send('showDisplay', [win.getNativeWindowHandle(), name, rect, dark]);
  }

  hideDisplay(name: 'main' | 'edit') {
    this.send('hideDisplay', [name]);
  }

  /** 방송 화면 PNG (자동 시험용) */
  /** 시험용: OBS 장면 항목의 실제 위치·회전·배율·자르기 */
  itemReport(sceneId: string, sourceId: string) {
    type R = { type: string; volume: number; position: { x: number; y: number }; rotation: number; scale: { x: number; y: number }; crop: { left: number; top: number; right: number; bottom: number }; alignment: number; size: { w: number; h: number } };
    return this.call<R | null>('itemReport', [sceneId, sourceId]).catch(() => null);
  }

  /** 시험용: 지금 전환 효과 */
  transitionReport() {
    return this.call<{ obsId: string; settings: Record<string, unknown>; ms: number; live: string }>('transitionReport', []).catch(() => null);
  }

  /** 시험용: 오디오 채널 */
  audioReport() {
    type R = Record<string, { channel: number; type: string; deviceId: string; deflection: number; muted: boolean }>;
    return this.call<R>('audioReport', []).catch(() => ({}) as R);
  }

  /** 시험용: OBS에 실제로 걸린 필터 */
  filterReport() {
    return this.call<Record<string, [string, boolean][]>>('filterReport', []).catch(() => ({}) as Record<string, [string, boolean][]>);
  }

  screenshot(dir: string) {
    return this.call<string | null>('screenshot', [dir], 20_000).catch(() => null);
  }

  /** 엔진 끄기: 정리를 기다리다 timeoutMs가 지나면 프로세스를 끊는다 */
  async shutdown(timeoutMs = 4000) {
    this.quitting = true;
    const child = this.child;
    if (!child) return;
    const exited = new Promise<void>((r) => child.once('exit', () => r()));
    this.send('shutdown');
    const timer = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), timeoutMs));
    if ((await Promise.race([exited, timer])) === 'timeout') {
      console.warn('[engine] 정리가 늦어 엔진 프로세스를 끊습니다');
      child.kill();
    }
  }
}
