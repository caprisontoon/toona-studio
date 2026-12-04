import { useEffect, useRef } from 'react';
import type { DrawingPoint } from '../types';

/**
 * 그림 후원 미리보기: 획 점(1920×1080 기준)을 캔버스에 그린다. 기존 리모컨과 같은 규칙.
 * - isRoot = 새 획. 다음 점이 없거나 다음 점도 새 획이면 점(원)으로 찍는다
 * - isTransparent = 지우개 (destination-out)
 */
export function drawStrokes(ctx: CanvasRenderingContext2D, pts: DrawingPoint[]) {
  ctx.clearRect(0, 0, 1920, 1080);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let i = 0;
  while (i < pts.length) {
    const p = pts[i];
    ctx.save();
    if (p.isTransparent) ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = p.color;
    ctx.fillStyle = p.color;
    ctx.lineWidth = p.size;
    const next = pts[i + 1];
    if (!next || next.isRoot) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      i++;
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    i++;
    while (i < pts.length && !pts[i].isRoot) {
      ctx.lineTo(pts[i].x, pts[i].y);
      i++;
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function DrawingCanvas({ points }: { points: DrawingPoint[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) drawStrokes(ctx, points);
  }, [points]);
  return <canvas ref={ref} width={1920} height={1080} aria-label="그림 후원 미리보기" className="block w-full aspect-video rounded-card bg-white" />;
}
