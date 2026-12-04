// 소스 그리기 + 다듬기(회전·뒤집기·자르기)와 색 보정 흉내. 편집 화면·장면 썸네일에서 쓴다.
// 크로마키 같은 필터는 실제 화면(OBS)에서만 보인다.
import { SourceView } from './SourceView';
import { cssFilterOf } from './filters';
import { cropInnerStyle, xfStyle } from './transform';
import type { StudioSource } from './store';

export function XfSourceView({ src }: { src: StudioSource }) {
  const inner = cropInnerStyle(src.xf?.crop);
  const view = <SourceView src={src} />;
  return (
    <div className="absolute inset-0" style={{ ...xfStyle(src.xf), filter: cssFilterOf(src.filters) }}>
      {inner ? (
        <div className="absolute inset-0 overflow-hidden">
          <div style={inner}>{view}</div>
        </div>
      ) : (
        view
      )}
    </div>
  );
}
