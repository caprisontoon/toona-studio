// 데이터 연결: 투네이션 서버(설치형 기본) 또는 예시 데이터(체험용 목업).
// 바꾸면 앱을 다시 불러온다 (백엔드가 처음 한 번 정해지기 때문).
import { desktop } from '../platform';

export type DataSource = 'mock' | 'server';
const KEY = 'toona.studio.dataSource';

/** 서버 연동은 설치형에서만 된다 (웹은 투네이션 서버가 다른 사이트의 요청을 막는다) */
export const canUseServer = !!desktop?.server;

function read(): DataSource {
  try {
    return localStorage.getItem(KEY) === 'mock' ? 'mock' : 'server';
  } catch {
    return 'server';
  }
}

export const dataSource: DataSource = canUseServer ? read() : 'mock';

export function switchDataSource(next: DataSource) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* noop */
  }
  location.reload();
}
