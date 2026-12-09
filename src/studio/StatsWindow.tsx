// 통계 창 · 자동 최적화 창.
// - 통계 창: 끊김의 세 가지 원인(그리기 늦음 / 압축 늦음 / 인터넷 늦음)을 나눠 보여 주고, 원인마다 고치는 법을 알려 준다.
//   수치는 방송 엔진이 1초마다 보내는 값(electron/obsEngine.ts sendStats). 끊김은 이 창을 연 뒤부터 센다 ([다시 세기]).
// - 자동 최적화: 엔진이 이 PC에서 인코더 성능을 재 보고 해상도·FPS·비트레이트·인코더를 추천한다. 적용은 사용자가 고른다.
import { CheckCircle2, Circle, Gauge, Loader2, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../state/app';
import { useStore } from '../state/store';
import { SBtn, Tag } from './parts';
import { ChildWindow } from './Window';
import { engineStore, hasEngine, runOptimize } from './engine';
import { ENCODER_LABEL, optimizeToSettings, pickEncoder, type EngineStats, type OptimizeResult } from './engineSpec';
import { resLabel, studioStore, type StreamSettings } from './store';
import { targetLabel } from './streamTargets';

// ------------------------------------------------------------------ 계산 (순수 함수)

/** 끊김 비율(%) → 상태. 1% 넘으면 주의, 5% 넘으면 문제 */
export function lagLevel(part: number, total: number): 'ok' | 'warn' | 'bad' | 'none' {
  if (!total) return 'none';
  const p = (part / total) * 100;
  return p >= 5 ? 'bad' : p >= 1 ? 'warn' : 'ok';
}

/** 기준 시점부터 늘어난 값 (엔진이 다시 켜져 수치가 줄면 0부터) */
export const since = (now: number | undefined, base: number | undefined) => Math.max(0, (now ?? 0) - (now !== undefined && base !== undefined && now >= base ? base : 0));

export const pct = (part: number, total: number) => (total ? `${((part / total) * 100).toFixed(1)}%` : '-');

// ------------------------------------------------------------------ 통계 창

export function StatsWindow() {
  const close = () => studioStore.set({ statsOpen: false });
  const detail = useStore(engineStore, (e) => e.detail);
  const history = useStore(engineStore, (e) => e.history);
  const stats = useStore(studioStore, (s) => s.stats);
  const live = useStore(studioStore, (s) => s.live.state === 'live');
  const fpsTarget = useStore(studioStore, (s) => s.stream.fps);
  const targets = useStore(studioStore, (s) => s.stream.targets);
  const targetStatus = useStore(studioStore, (s) => s.targetStatus);
  // 이 창을 연(또는 다시 센) 때의 값
  const [base, setBase] = useState<EngineStats | null>(() => engineStore.get().detail);
  // 창을 연 뒤에 첫 수치가 들어오면 그때를 기준으로 센다 (안 그러면 [다시 세기] 전까지 늘 0)
  useEffect(() => {
    if (!base && detail) setBase(detail);
  }, [base, detail]);
  const b = base ?? detail;
  const d = detail;
  const render = { part: since(d?.renderLagged, b?.renderLagged), total: since(d?.renderTotal, b?.renderTotal) };
  const encode = { part: since(d?.encodeSkipped, b?.encodeSkipped), total: since(d?.encodeTotal, b?.encodeTotal) + since(d?.encodeSkipped, b?.encodeSkipped) };
  // 인터넷 끊김은 이번 방송 전체 (송출 출력이 방송마다 새로 만들어진다)
  const net = { part: d ? d.dropped : stats.dropped, total: d ? d.total : 0 };
  const outputs = d?.outputs ?? [];
  const label = (id: string) => {
    if (id === 'main') return '기본 송출';
    const i = targets.findIndex((t) => t.id === id);
    return i >= 0 ? targetLabel(targets[i], i) : id;
  };
  return (
    <ChildWindow
      testId="stats-window"
      title="통계"
      onClose={close}
      width={760}
      height={720}
      footer={
        <>
          <span className="flex-1 text-micro text-text-tertiary">{hasEngine ? '방송 엔진의 실제 수치예요 (1초마다).' : '웹 화면이라 방송 중일 때만 흉내 값이 보여요. 설치형 프로그램에서는 실제 수치가 보여요.'}</span>
          <SBtn
            variant="secondary"
            onClick={() => studioStore.set({ statsOpen: false, optimizeOpen: true })}
          >
            <Sparkles size={14} /> 자동 최적화
          </SBtn>
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-5">
        <div className="grid grid-cols-4 gap-2">
          <Card k="CPU" v={d || live ? `${d?.cpu ?? stats.cpu}%` : '-'} warn={(d?.cpu ?? stats.cpu) >= 80} />
          <Card k="FPS" v={d || live ? `${d?.fps ?? stats.fps} / ${fpsTarget}` : '-'} warn={!!(d || live) && (d?.fps ?? stats.fps) < fpsTarget - 2} />
          <Card k="메모리" v={d?.memoryMb ? `${d.memoryMb.toLocaleString()} MB` : '-'} />
          <Card k="디스크 남은 공간" v={d?.diskMb ? `${(d.diskMb / 1024).toFixed(1)} GB` : '-'} warn={!!d?.diskMb && d.diskMb < 5 * 1024} />
        </div>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-body font-bold text-text">끊김 원인</h3>
            <span className="text-micro text-text-tertiary">그리기·압축은 이 창을 연 뒤부터 세요</span>
            <SBtn size="sm" variant="ghost" onClick={() => setBase(engineStore.get().detail)}>
              <RotateCcw size={12} /> 다시 세기
            </SBtn>
          </div>
          <LagRow
            name="그리기 늦음 (렌더링 지연)"
            desc={`장면을 그리는 게 늦어 빠진 프레임이에요.${d?.renderMs ? ` 한 장 그리는 데 평균 ${d.renderMs}ms.` : ''}`}
            tip="장면의 소스(특히 웹 페이지·움직이는 위젯·고해상도 캡처)를 줄이거나, 게임의 FPS 제한을 걸어 그래픽 카드에 여유를 주세요."
            {...render}
          />
          <LagRow name="압축 늦음 (인코딩 지연)" desc="영상을 압축하는 게 늦어 건너뛴 프레임이에요." tip="해상도나 FPS를 낮추거나, 하드웨어 인코더(엔비디아·인텔·AMD)를 쓰세요. [자동 최적화]가 이 PC에 맞는 값을 골라 줘요." {...encode} />
          <LagRow
            name="인터넷 늦음 (네트워크 끊김)"
            desc="방송 서버로 보내지 못해 버린 프레임이에요 (이번 방송 전체)."
            tip="비트레이트를 낮추거나 유선 인터넷을 쓰세요. 함께 송출이 있으면 업로드가 그만큼 늘어요."
            {...net}
          />
        </section>

        <section className="grid grid-cols-2 gap-3">
          <Spark title="CPU" unit="%" values={history.map((h) => h.cpu)} max={100} />
          <Spark title="비트레이트" unit="kbps" values={history.map((h) => h.kbps)} />
        </section>

        <section className="space-y-2">
          <h3 className="text-body font-bold text-text">송출</h3>
          {outputs.length === 0 && !live ? (
            <p className="text-caption text-text-tertiary">방송 중일 때 보내는 곳마다 비트레이트와 끊긴 프레임이 보여요.</p>
          ) : (
            <table className="w-full text-caption">
              <thead className="text-text-tertiary">
                <tr className="text-left">
                  <th className="py-1 font-semibold">보내는 곳</th>
                  <th className="py-1 font-semibold">상태</th>
                  <th className="py-1 font-semibold text-right">비트레이트</th>
                  <th className="py-1 font-semibold text-right">끊긴 프레임</th>
                </tr>
              </thead>
              <tbody className="text-text">
                {(outputs.length ? outputs : [{ id: 'main', kbps: stats.kbps, dropped: stats.dropped, total: 0 }]).map((o) => {
                  const st = o.id === 'main' ? (targetStatus.main?.state ?? (live ? 'live' : 'off')) : (targetStatus[o.id]?.state ?? 'off');
                  return (
                    <tr key={o.id} className="border-t border-line-subtle">
                      <td className="py-1.5">{label(o.id)}</td>
                      <td className="py-1.5">{st === 'live' ? <Tag tone="success">나가는 중</Tag> : st === 'reconnecting' ? <Tag tone="warning">다시 연결 중</Tag> : <Tag tone="muted">{st === 'starting' ? '연결 중' : '멈춤'}</Tag>}</td>
                      <td className="py-1.5 text-right font-num">{o.kbps.toLocaleString()} kbps</td>
                      <td className="py-1.5 text-right font-num">
                        {o.dropped.toLocaleString()} <span className="text-text-tertiary">({pct(o.dropped, o.total)})</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </ChildWindow>
  );
}

function Card({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className={`rounded-control border px-3 py-2 ${warn ? 'border-warning-line bg-warning-tint' : 'border-line bg-surface-raised'}`}>
      <div className="text-micro text-text-tertiary">{k}</div>
      <div className={`font-num text-title font-bold ${warn ? 'text-warning-text' : 'text-text'}`}>{v}</div>
    </div>
  );
}

function LagRow({ name, desc, tip, part, total }: { name: string; desc: string; tip: string; part: number; total: number }) {
  const level = lagLevel(part, total);
  const color = { ok: 'bg-success', warn: 'bg-warning', bad: 'bg-danger', none: 'bg-line' }[level];
  const ratio = total ? Math.min(1, (part / total) * 10) : 0; // 10%면 막대가 꽉 찬다
  return (
    <div data-testid="lag-row" className="rounded-control border border-line bg-surface-raised px-3 py-2">
      <div className="flex items-center gap-2">
        <span className={`w-2 h-2 rounded-pill ${color}`} />
        <span className="flex-1 text-body font-semibold text-text">{name}</span>
        <span className="font-num text-caption text-text">
          {part.toLocaleString()} / {total.toLocaleString()} <span className="text-text-tertiary">({pct(part, total)})</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-pill bg-line-subtle overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${ratio * 100}%` }} />
      </div>
      <div className="mt-1 text-micro text-text-tertiary">{desc}</div>
      {(level === 'warn' || level === 'bad') && <div className="mt-1 text-micro text-warning-text">해결: {tip}</div>}
    </div>
  );
}

/** 최근 2분 꺾은선 */
function Spark({ title, unit, values, max }: { title: string; unit: string; values: number[]; max?: number }) {
  const W = 320;
  const H = 70;
  const top = Math.max(max ?? 0, ...values, 1);
  const pts = values.map((v, i) => `${values.length < 2 ? W : (i / (values.length - 1)) * W},${H - (v / top) * H}`).join(' ');
  const last = values[values.length - 1];
  return (
    <div className="rounded-control border border-line bg-surface-raised p-3">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 text-caption font-semibold text-text-secondary">{title} · 최근 2분</span>
        <span className="font-num text-caption text-text">{last !== undefined ? `${last.toLocaleString()} ${unit}` : '-'}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 w-full h-[70px]">
        <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} className="stroke-line" strokeWidth="1" />
        {values.length > 1 && <polyline points={pts} fill="none" className="stroke-brand" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ 자동 최적화 창

const PHASES = [
  ['preflight', '준비'],
  ['hardware', '컴퓨터 성능 재기'],
  ['bandwidth', '인터넷 확인'],
  ['recommendation', '추천 고르기'],
  ['cleanup', '정리'],
] as const;

export function OptimizeWindow() {
  const close = () => studioStore.set({ optimizeOpen: false });
  const s = useStore(studioStore, (x) => x.stream);
  const busy = useStore(studioStore, (x) => x.live.state !== 'off' || !!x.recording);
  const progress = useStore(engineStore, (e) => e.optimize);
  const encoders = useStore(engineStore, (e) => (e.status.state === 'ready' ? e.status.encoders : []));
  const [stage, setStage] = useState<'intro' | 'running' | 'done'>('intro');
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const start = async () => {
    setStage('running');
    const r = await runOptimize();
    setResult(r);
    setStage('done');
  };
  const rec = result?.ok ? optimizeToSettings(result) : null;
  const apply = () => {
    if (!rec) return;
    studioStore.set((x) => ({ stream: { ...x.stream, ...rec } }));
    api.toast('추천 설정을 적용했어요');
    close();
  };
  const encName = (e: StreamSettings['encoder']) => (e === 'auto' ? `자동 (${ENCODER_LABEL[pickEncoder('auto', encoders)] ?? '이 PC에 맞게'})` : (ENCODER_LABEL[pickEncoder(e, encoders)] ?? e));
  const phaseIdx = progress ? PHASES.findIndex(([p]) => p === progress.phase) : -1;
  return (
    <ChildWindow
      testId="optimize-window"
      title="자동 최적화"
      onClose={close}
      width={600}
      height={560}
      footer={
        <>
          <span className="flex-1" />
          {stage === 'done' && rec ? (
            <>
              <SBtn variant="ghost" onClick={close}>
                그대로 두기
              </SBtn>
              <SBtn variant="primary" onClick={apply} data-testid="optimize-apply">
                추천 설정 적용
              </SBtn>
            </>
          ) : stage === 'intro' ? (
            <>
              <SBtn variant="ghost" onClick={close}>
                취소
              </SBtn>
              <SBtn variant="primary" disabled={busy} onClick={() => void start()} data-testid="optimize-start">
                <Gauge size={14} /> 재 보기 시작
              </SBtn>
            </>
          ) : (
            <SBtn variant="ghost" disabled={stage === 'running'} onClick={close}>
              닫기
            </SBtn>
          )}
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-4">
        {stage === 'intro' && (
          <>
            <p className="text-body text-text leading-relaxed">이 컴퓨터가 영상을 얼마나 빨리 압축하는지 재 보고, 끊기지 않게 방송할 수 있는 해상도·FPS·비트레이트·인코더를 추천해요. 30초~1분쯤 걸려요.</p>
            <Current s={s} encName={encName} />
            {busy && (
              <p className="flex items-center gap-1.5 text-caption text-warning-text">
                <TriangleAlert size={14} /> 방송·녹화 중에는 잴 수 없어요. 끝난 뒤에 해 주세요.
              </p>
            )}
            <p className="text-micro text-text-tertiary">재는 동안 게임 같은 무거운 프로그램은 잠시 꺼 두면 더 정확해요. 추천을 보고 [적용]을 눌러야 바뀌어요.</p>
          </>
        )}
        {stage === 'running' && (
          <div className="space-y-3">
            <div className="h-2 rounded-pill bg-line-subtle overflow-hidden">
              <div className="h-full bg-brand transition-all" style={{ width: `${Math.round(((phaseIdx < 0 ? 0 : phaseIdx) + (progress?.progress ?? 0)) * (100 / PHASES.length))}%` }} />
            </div>
            <ul className="space-y-2">
              {PHASES.map(([id, name], i) => (
                <li key={id} className="flex items-center gap-2 text-body">
                  {i < phaseIdx ? <CheckCircle2 size={16} className="text-success" /> : i === phaseIdx ? <Loader2 size={16} className="text-link animate-spin" /> : <Circle size={16} className="text-text-tertiary" />}
                  <span className={i <= phaseIdx ? 'text-text' : 'text-text-tertiary'}>{name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {stage === 'done' && result && !result.ok && (
          <p className="flex items-start gap-1.5 text-body text-danger-text">
            <TriangleAlert size={16} className="shrink-0 mt-0.5" /> {result.error}
          </p>
        )}
        {stage === 'done' && result?.ok && rec && (
          <>
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-body font-bold text-text">추천 설정</h3>
              <Tag tone={result.confidence === 'high' ? 'success' : result.confidence === 'medium' ? 'brand' : 'muted'}>{result.source === 'engine' ? `이 PC에서 잰 값 · 믿음 ${{ high: '높음', medium: '보통', low: '낮음' }[result.confidence]}` : '추정값'}</Tag>
            </div>
            <table data-testid="optimize-result" className="w-full text-body">
              <thead className="text-caption text-text-tertiary">
                <tr className="text-left">
                  <th className="py-1 font-semibold">항목</th>
                  <th className="py-1 font-semibold">지금</th>
                  <th className="py-1 font-semibold">추천</th>
                </tr>
              </thead>
              <tbody>
                <Cmp k="해상도" a={resLabel(s)} b={resLabel(rec)} />
                <Cmp k="FPS" a={`${s.fps}`} b={`${rec.fps}`} />
                <Cmp k="비트레이트" a={`${s.bitrate.toLocaleString()} kbps`} b={`${rec.bitrate.toLocaleString()} kbps`} />
                <Cmp k="인코더" a={encName(s.encoder)} b={encName(rec.encoder)} />
              </tbody>
            </table>
            {result.warnings.length > 0 && (
              <ul className="space-y-1">
                {result.warnings.map((w) => (
                  <li key={w} className="flex items-start gap-1.5 text-caption text-text-secondary">
                    <TriangleAlert size={13} className="shrink-0 mt-0.5 text-warning" /> {w}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </ChildWindow>
  );
}

function Current({ s, encName }: { s: StreamSettings; encName: (e: StreamSettings['encoder']) => string }) {
  return (
    <div className="rounded-control border border-line bg-surface-raised px-3 py-2 text-caption text-text-secondary">
      지금 설정: <span className="font-num text-text">{resLabel(s)} {s.fps}fps · {s.bitrate.toLocaleString()}kbps</span> · {encName(s.encoder)}
    </div>
  );
}

function Cmp({ k, a, b }: { k: string; a: string; b: string }) {
  const changed = a !== b;
  return (
    <tr className="border-t border-line-subtle">
      <td className="py-1.5 text-text-secondary">{k}</td>
      <td className="py-1.5 font-num text-text">{a}</td>
      <td className={`py-1.5 font-num ${changed ? 'text-link font-semibold' : 'text-text'}`}>{b}</td>
    </tr>
  );
}
