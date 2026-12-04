// 변형 편집 창: 위치·크기(픽셀) · 회전 · 뒤집기 · 자르기를 숫자로 고친다 (소스 오른쪽 클릭 › 변형 › 변형 편집, Ctrl+E).
import { FlipHorizontal2, FlipVertical2, Lock, RotateCcw, RotateCw } from 'lucide-react';
import { useStore } from '../state/store';
import { SBtn, RangeField, inputCls } from './parts';
import { ChildWindow } from './Window';
import { XfSourceView } from './XfSourceView';
import { NO_CROP, clampCrop, isIdentity, normRotation, type Crop } from './transform';
import { findSource, resetTransform, setSourceRect, setTransform, studioStore, verticalRect } from './store';

export function TransformWindow({ id }: { id: string }) {
  const src = useStore(studioStore, (s) => findSource(id, s));
  const vertical = useStore(studioStore, (s) => s.dualOutput && s.selectedDisplay === 'vertical');
  const close = () => studioStore.set({ transformEditor: null });
  if (!src) return null;
  const [W, H] = vertical ? [1080, 1920] : [1920, 1080];
  const r = vertical ? verticalRect(src) : src;
  const px = { x: Math.round(r.x * W), y: Math.round(r.y * H), w: Math.round(r.w * W), h: Math.round(r.h * H) };
  const setPx = (k: keyof typeof px, v: number) => {
    const n = { ...px, [k]: k === 'w' || k === 'h' ? Math.max(8, v) : v };
    setSourceRect(src.id, { x: n.x / W, y: n.y / H, w: n.w / W, h: n.h / H });
  };
  const xf = src.xf ?? {};
  const rot = normRotation(xf.rotation ?? 0);
  const crop = clampCrop(xf.crop ?? NO_CROP);
  const setCrop = (k: keyof Crop, pct: number) => setTransform(src.id, { crop: { ...crop, [k]: pct / 100 } });
  const off = src.locked;

  return (
    <ChildWindow
      testId="transform-window"
      title={`${src.name} 변형 편집`}
      onClose={close}
      width={760}
      height={640}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">{vertical ? '세로 화면(1080×1920) 기준이에요.' : '가로 화면(1920×1080) 기준이에요.'} 바꾼 값은 바로 적용돼요.</span>
          <SBtn variant="ghost" disabled={off || isIdentity(src.xf)} onClick={() => resetTransform(src.id)}>
            회전·뒤집기·자르기 없애기
          </SBtn>
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full flex">
        {/* 미리보기: 소스 상자 모양 그대로 */}
        <div className="w-[300px] shrink-0 bg-surface-sunken border-r border-line flex items-center justify-center p-6">
          <div className="relative max-w-full max-h-full overflow-hidden bg-[repeating-conic-gradient(#2a2d33_0_25%,#1c1e22_0_50%)] bg-[length:16px_16px]" style={{ aspectRatio: `${Math.max(1, px.w)} / ${Math.max(1, px.h)}`, width: px.w >= px.h ? '100%' : 'auto', height: px.w >= px.h ? 'auto' : '100%', containerType: 'size' }}>
            <XfSourceView src={src} />
          </div>
        </div>

        <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
          {off && (
            <p className="flex items-center gap-1.5 text-caption text-warning-text">
              <Lock size={13} /> 잠근 소스예요. 소스 메뉴에서 잠금을 풀면 고칠 수 있어요.
            </p>
          )}
          <section>
            <h3 className="text-caption font-bold text-text-secondary mb-2">위치 · 크기 (픽셀)</h3>
            <div className="grid grid-cols-4 gap-2">
              <Num label="X" value={px.x} disabled={off} onChange={(v) => setPx('x', v)} />
              <Num label="Y" value={px.y} disabled={off} onChange={(v) => setPx('y', v)} />
              <Num label="너비" value={px.w} disabled={off} onChange={(v) => setPx('w', v)} />
              <Num label="높이" value={px.h} disabled={off} onChange={(v) => setPx('h', v)} />
            </div>
          </section>

          <section>
            <h3 className="text-caption font-bold text-text-secondary mb-2">회전 · 뒤집기</h3>
            <div className="flex items-end gap-2 flex-wrap">
              <div className="w-28">
                <Num label="각도 (°)" value={rot} disabled={off} onChange={(v) => setTransform(src.id, { rotation: v })} />
              </div>
              <SBtn size="sm" variant="secondary" disabled={off} onClick={() => setTransform(src.id, { rotation: rot - 90 })} aria-label="반시계 방향 90° 회전">
                <RotateCcw size={14} /> 90°
              </SBtn>
              <SBtn size="sm" variant="secondary" disabled={off} onClick={() => setTransform(src.id, { rotation: rot + 90 })} aria-label="시계 방향 90° 회전">
                <RotateCw size={14} /> 90°
              </SBtn>
              <span className="w-2" />
              <SBtn size="sm" variant={xf.flipH ? 'primary' : 'secondary'} disabled={off} aria-pressed={!!xf.flipH} onClick={() => setTransform(src.id, { flipH: !xf.flipH })}>
                <FlipHorizontal2 size={14} /> 좌우 뒤집기
              </SBtn>
              <SBtn size="sm" variant={xf.flipV ? 'primary' : 'secondary'} disabled={off} aria-pressed={!!xf.flipV} onClick={() => setTransform(src.id, { flipV: !xf.flipV })}>
                <FlipVertical2 size={14} /> 상하 뒤집기
              </SBtn>
            </div>
          </section>

          <section>
            <h3 className="text-caption font-bold text-text-secondary mb-1">자르기</h3>
            <p className="text-micro text-text-tertiary mb-2">원본에서 각 가장자리를 얼마나 잘라 낼지 정해요. 남은 부분이 상자에 맞춰 커져요.</p>
            <fieldset disabled={off} className="grid grid-cols-2 gap-x-6 gap-y-3 disabled:opacity-50">
              <RangeField label="왼쪽" value={Math.round(crop.l * 100)} min={0} max={90} unit="%" onChange={(v) => setCrop('l', v)} />
              <RangeField label="오른쪽" value={Math.round(crop.r * 100)} min={0} max={90} unit="%" onChange={(v) => setCrop('r', v)} />
              <RangeField label="위" value={Math.round(crop.t * 100)} min={0} max={90} unit="%" onChange={(v) => setCrop('t', v)} />
              <RangeField label="아래" value={Math.round(crop.b * 100)} min={0} max={90} unit="%" onChange={(v) => setCrop('b', v)} />
            </fieldset>
          </section>
        </div>
      </div>
    </ChildWindow>
  );
}

function Num({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <label className="block">
      <span className="block text-micro text-text-tertiary mb-1">{label}</span>
      <input
        type="number"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.round(v));
        }}
        className={`${inputCls} font-num`}
      />
    </label>
  );
}
