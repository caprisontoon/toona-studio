// 치어(CHEAR) 연동 — 메인 프로세스 쪽.
// 지금은 개발 서버의 API 분석 창만 있다. 기록으로 채널 정보·송출 설정을 받는 주소를 알아낸 뒤 여기에 로그인과 정보 받기를 만든다.
// 나중에 치어 OAuth(https://chear.live/open/v1/oauth-llms.txt)로 바꿀 때 이 파일만 고치면 되게, 치어 서버와 주고받는 코드는 모두 여기에 둔다.
import type { BrowserWindow } from 'electron';
import { openWidgetProbe, type ProbeResult } from './widgetProbe';

/** 개발과 운영은 계정·채널이 따로인 다른 서버다. 운영은 실제 방송 채널이라 아직 연결하지 않는다 */
const CHEAR_HOST = 'https://dev.chear.live';
/** 투네이션 로그인과 섞이지 않게 쿠키 저장소를 따로 쓴다 */
const PARTITION = 'persist:chear-dev';

export function openChearProbe(parent: BrowserWindow | null, log: (text: string) => void): Promise<ProbeResult> {
  return openWidgetProbe({ site: 'chear', host: CHEAR_HOST, partition: PARTITION, secrets: {}, parent, log });
}
