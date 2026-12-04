// 장면 작은 미리보기 (장면 목록·첫 실행 안내). 가로 화면(16:9) 기준으로 보이는 소스만 그린다.
import { memo } from 'react';
import { XfSourceView } from '../XfSourceView';
import type { Scene } from '../store';

export const SceneThumb = memo(function SceneThumb({ scene, className = '' }: { scene: Scene; className?: string }) {
  return (
    <span aria-hidden className={`relative block aspect-video shrink-0 overflow-hidden rounded-[3px] bg-black ${className}`} style={{ containerType: 'size' }}>
      {[...scene.sources].reverse().map((src) =>
        src.visible && (src.display ?? 'both') !== 'vertical' ? (
          <span key={src.id} className="absolute pointer-events-none" style={{ left: `${src.x * 100}%`, top: `${src.y * 100}%`, width: `${src.w * 100}%`, height: `${src.h * 100}%` }}>
            <XfSourceView src={src} />
          </span>
        ) : null,
      )}
    </span>
  );
});
