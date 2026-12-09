// 메인 프로세스 쪽 방송 엔진 창구. 엔진(ObsEngine)은 별도 프로세스(engineHost.ts)에서 돌고, 여기서 메시지로 부린다.
// - 엔진 프로세스가 죽으면 오류 기록에 남기고, 송출·녹화를 꺼진 상태로 알린 뒤 엔진을 다시 켠다
//   (마지막 장면 모습·해상도·미리보기 자리를 그대로 다시 보낸다). 5분 안에 3번 넘게 죽으면 더 켜지 않는다.
// - 끌 때는 엔진에 정리를 맡기고, 몇 초 안에 안 끝나면 프로세스를 끊는다.
import { utilityProcess, type BrowserWindow, type UtilityProcess } from 'electron';
import type { EnginePaths } from './obsEngine';
import { appLog } from './appLog';
import { killTree } from './quitCleanup';
import type { DeviceKind, DeviceList, DisplayRect, EngineEvent, EngineSnapshot, EngineStatus, OptimizeRequest, OptimizeResult, OutputState, RecordOptions, StreamStart, TargetsStart, VideoConfig } from '../src/studio/engineSpec';

type Result = { ok: true } | { ok: false; error: string };

export class EngineClient {
  private child: UtilityProcess | null = null;
  private status: EngineStatus = { state: 'starting' };
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private stream: OutputState = 'off';
  private recording: OutputState = 'off';
  private replay: OutputState = 'off';
  private vcam: OutputState = 'off';
  /** 함께 송출 대상별 상태 (화면을 다시 불러오면 다시 알려 준다) */
  private targets = new Map<string, OutputState>();
  private quitting = false;
  /** 다시 켤 때 그대로 보낼 마지막 값들 */
  private overlayBase = '';
  private video: VideoConfig | null = null;
  private lastSnap: EngineSnapshot | null = null;
  private displays = new Map<string, { win: BrowserWindow; rect: DisplayRect; dark: boolean; scene?: string }>();
  /** 최근에 엔진이 멈춘 시각들 (다시 켜기 횟수 제한) */
  private crashes: number[] = [];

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

  /** 송출 중 (시작·다시 연결·끝내는 중 포함) */
  isStreaming() {
    return this.stream !== 'off';
  }

  isBusy() {
    return this.stream !== 'off' || this.recording !== 'off' || this.replay !== 'off';
  }

  start(overlayBase: string, video: VideoConfig) {
    if (this.child) return;
    this.overlayBase = overlayBase;
    this.video = video;
    const child = utilityProcess.fork(this.hostScript, [], { serviceName: 'toona-engine', stdio: 'inherit' });
    this.child = child;
    child.on('message', (m: { type: string; event?: EngineEvent; id?: number; result?: unknown; error?: string; level?: 'info' | 'warn' | 'error'; text?: string }) => {
      if (m.type === 'event' && m.event) this.onEvent(m.event);
      else if (m.type === 'log' && m.text) appLog(m.level ?? 'warn', '[엔진]', m.text);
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
      appLog('error', `[엔진] 방송 엔진 프로세스가 멈춤 (코드 ${code}, 송출 ${this.stream}, 녹화 ${this.recording})`);
      // 송출·녹화 중이었다면 꺼진 것으로 알린다
      if (this.stream !== 'off') this.onEvent({ type: 'stream', state: 'off', crashed: true, error: '방송 엔진이 멈춰 송출이 끊겼어요. 엔진을 다시 켜고 있어요. 준비되면 이어서 방송할지 물어볼게요.' });
      if (this.recording !== 'off') this.onEvent({ type: 'recording', state: 'off', error: '방송 엔진이 멈춰 녹화가 끊겼어요.' });
      if (this.replay !== 'off') this.onEvent({ type: 'replay', state: 'off', error: '방송 엔진이 멈춰 리플레이 버퍼가 꺼졌어요.' });
      if (this.vcam !== 'off') this.onEvent({ type: 'vcam', state: 'off', error: '방송 엔진이 멈춰 가상 카메라가 꺼졌어요.' });
      for (const [id, st] of this.targets) if (st !== 'off') this.onEvent({ type: 'target', id, state: 'off' });
      this.targets.clear();
      const now = Date.now();
      this.crashes = [...this.crashes.filter((t) => now - t < 5 * 60_000), now];
      if (this.crashes.length > 3) {
        appLog('error', '[엔진] 5분 안에 여러 번 멈춰서 다시 켜지 않음');
        this.onEvent({ type: 'status', status: { state: 'error', message: `방송 엔진이 계속 멈춰요 (코드 ${code}). 프로그램을 다시 켜 주세요.` } });
        return;
      }
      this.onEvent({ type: 'status', status: { state: 'starting' } });
      setTimeout(() => this.restart(), 1000);
    });
    child.postMessage({ type: 'init', paths: this.paths() });
    this.send('start', [overlayBase, video]);
  }

  /** 멈춘 엔진 다시 켜기: 마지막 장면 모습·미리보기 자리를 다시 보낸다 */
  private restart() {
    if (this.quitting || this.child || !this.video) return;
    appLog('info', '[엔진] 방송 엔진을 다시 켭니다');
    this.start(this.overlayBase, this.video);
    if (this.lastSnap) this.send('sync', [this.lastSnap]);
    for (const [name, d] of this.displays) if (!d.win.isDestroyed()) this.showDisplay(d.win, name, d.rect, d.dark, d.scene);
  }

  /** 화면을 다시 불러온 뒤: 엔진 상태·송출·녹화 상태를 다시 알려 준다 (방송은 화면과 따로 계속된다) */
  replayState() {
    this.emit({ type: 'status', status: this.status });
    if (this.stream !== 'off') this.emit({ type: 'stream', state: this.stream });
    if (this.recording !== 'off') this.emit({ type: 'recording', state: this.recording });
    if (this.replay !== 'off') this.emit({ type: 'replay', state: this.replay });
    if (this.vcam !== 'off') this.emit({ type: 'vcam', state: this.vcam });
    for (const [id, state] of this.targets) if (state !== 'off') this.emit({ type: 'target', id, state });
  }

  private onEvent(ev: EngineEvent) {
    if (ev.type === 'status') this.status = ev.status;
    else if (ev.type === 'stream') this.stream = ev.state;
    else if (ev.type === 'recording') this.recording = ev.state;
    else if (ev.type === 'replay') this.replay = ev.state;
    else if (ev.type === 'vcam') this.vcam = ev.state;
    else if (ev.type === 'target') this.targets.set(ev.id, ev.state);
    if (ev.type === 'stream' && ev.state === 'off') this.targets.clear();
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
    this.lastSnap = snap;
    this.send('sync', [snap]);
  }

  setVideo(v: VideoConfig) {
    this.video = v;
    this.send('setVideo', [v]);
  }

  /** 스트림 키는 메시지로 엔진 프로세스 메모리에만 넘어가고 저장·기록하지 않는다 */
  startStream(opts: StreamStart) {
    return this.result('startStream', [opts]);
  }

  stopStream() {
    this.send('stopStream');
  }

  /** 함께 송출 대상만 시작 (키는 메시지로 엔진 프로세스 메모리에만) */
  startTargets(opts: TargetsStart) {
    return this.result('startTargets', [opts]);
  }

  /** 함께 송출 대상 멈추기 (ids가 없으면 모두) */
  stopTargets(ids?: string[]) {
    this.send('stopTargets', [ids]);
  }

  /** 기본 송출만 멈추기 */
  stopMain() {
    this.send('stopMain');
  }

  startRecording(opts: RecordOptions) {
    return this.result('startRecording', [opts]);
  }

  startReplay(opts: RecordOptions) {
    return this.result('startReplay', [opts]);
  }

  stopReplay() {
    this.send('stopReplay');
  }

  /** 자동 최적화 (엔진이 인코더 성능을 재는 데 1분 넘게 걸릴 수 있다) */
  optimize(req: OptimizeRequest): Promise<OptimizeResult> {
    return this.call<OptimizeResult>('optimize', [req], 120_000).catch((e: Error) => ({ ok: false as const, error: e.message }));
  }

  saveReplay() {
    return this.result('saveReplay', []);
  }

  /** 가상 카메라: 처음 켤 때 장치 설치(관리자 확인 창)를 기다리므로 넉넉히 */
  async startVirtualCam(): Promise<Result> {
    try {
      return await this.call<Result>('startVirtualCam', [], 120_000);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  stopVirtualCam() {
    this.send('stopVirtualCam');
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

  /** name: main(방송 화면) · edit(스튜디오 모드 편집 장면) · proj-N(프로젝터, scene이 없으면 방송 화면) */
  showDisplay(win: BrowserWindow, name: string, rect: DisplayRect, dark: boolean, scene?: string) {
    this.displays.set(name, { win, rect, dark, scene });
    this.send('showDisplay', [win.getNativeWindowHandle(), name, rect, dark, scene]);
  }

  hideDisplay(name: string) {
    this.displays.delete(name);
    this.send('hideDisplay', [name]);
  }

  /** 방송 화면 PNG (자동 시험용) */
  /** 시험용: OBS 장면 항목의 실제 위치·회전·배율·자르기 */
  itemReport(sceneId: string, sourceId: string) {
    type R = { type: string; volume: number; position: { x: number; y: number }; rotation: number; scale: { x: number; y: number }; crop: { left: number; top: number; right: number; bottom: number }; alignment: number; size: { w: number; h: number }; visible: boolean; vertical: { position: { x: number; y: number }; bounds: { x: number; y: number }; visible: boolean } | null };
    return this.call<R | null>('itemReport', [sceneId, sourceId]).catch(() => null);
  }

  /** 시험용: 지금 전환 효과 */
  transitionReport() {
    return this.call<{ obsId: string; settings: Record<string, unknown>; ms: number; live: string }>('transitionReport', []).catch(() => null);
  }

  /** 시험용: 스튜디오 모드 (방송 장면 · 방송 화면에 든 OBS 장면 이름 · T바 · 지우기를 기다리는 복사본 수) */
  studioReport() {
    return this.call<{ program: string; live: string; tbar: number | null; retired: number }>('studioReport', []).catch(() => null);
  }

  /** 시험용: 오디오 채널 */
  audioReport() {
    type R = Record<string, { channel: number; type: string; deviceId: string; deflection: number; muted: boolean; monitoring: number; sync: { sec: number; nsec: number }; mixers: number }>;
    return this.call<R>('audioReport', []).catch(() => ({}) as R);
  }

  /** 시험용: OBS에 실제로 걸린 필터 */
  filterReport() {
    return this.call<Record<string, [string, boolean][]>>('filterReport', []).catch(() => ({}) as Record<string, [string, boolean][]>);
  }

  screenshot(dir: string, vertical = false) {
    return this.call<string | null>('screenshot', [dir, vertical], 20_000).catch(() => null);
  }

  /**
   * 엔진 끄기. 끝나면 엔진 프로세스는 물론 그 아래 OBS 엔진 서버(obs64.exe)·브라우저 소스까지 모두 끝나 있다.
   *
   * 윈도우: 엔진이 출력·장면을 정리(teardown)한 뒤, 메인이 엔진 프로세스를 자식까지 한꺼번에 끝낸다 (taskkill /T).
   * 예전처럼 엔진이 연결만 끊고 나가면 OBS 엔진 서버가 혼자 남아 정리하는데, 그 사이 미리보기 창(엔진 서버의 창)이
   * 우리 창 안에 붙어 있어 우리 창을 닫다가 두 프로그램이 서로를 기다리며 멈추고 작업 관리자에 남았다.
   * 녹화·리플레이 버퍼가 돌고 있었으면 파일 마무리를 위해 조금 더 기다린다.
   * 그 밖(시험용 리눅스 등): 엔진이 연결을 끊고 스스로 나간다.
   */
  async shutdown(timeoutMs = 4000) {
    this.quitting = true;
    const child = this.child;
    if (!child) return;
    const exited = new Promise<'exit'>((r) => child.once('exit', () => r('exit')));
    const timer = (ms: number) => new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), ms));
    if (process.platform === 'win32') {
      const r = await Promise.race([this.call<{ busy?: boolean }>('teardown', [], timeoutMs).catch(() => null), exited.then(() => null)]);
      if (r?.busy) await timer(3000);
      await killTree(child.pid, () => child.kill());
      await Promise.race([exited, timer(1000)]);
      return;
    }
    this.send('shutdown');
    if ((await Promise.race([exited, timer(timeoutMs)])) === 'timeout') {
      console.warn('[engine] 정리가 늦어 엔진 프로세스를 끊습니다');
      await killTree(child.pid, () => child.kill());
    }
  }
}
