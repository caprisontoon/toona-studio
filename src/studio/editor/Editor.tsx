// 편집기 화면: 기능 창(미리보기·장면·소스·믹서·장면 전환·제어·통계·다중 송출)을 OBS의 '독'처럼 자유롭게 놓는다.
// 추가·닫기·옮기기·크기 조절은 리모컨 위젯과 같은 방식 (dock/TileCanvas.tsx). 배치는 studioStore.panels에 저장.
import { TileCanvas } from '../dock/TileCanvas';

export function Editor() {
  return <TileCanvas />;
}
