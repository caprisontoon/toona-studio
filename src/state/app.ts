// 앱 전체 상태 연결 (투네이션 서버 데이터 + 앱 설정).
// 리모컨(remote01)의 데이터 계층을 그대로 가져왔다: 후원·대기 중인 후원·퀵 제어(일시 정지·스킵)·볼륨 등.
// 스튜디오는 창이 하나라 리모컨처럼 창 사이에 상태를 나눠 줄 필요가 없다.
import type { RemoteBackend } from '../api/backend';
import { MockBackend } from '../api/mock';
import { ServerBackend } from '../api/serverBackend';
import { dataSource } from '../lib/dataSource';
import { desktop } from '../platform';
import type { Settings } from '../types';
import { dataStore, settingsStore } from './stores';

export type Api = RemoteBackend & { updateSettings(patch: Partial<Settings>): void };

export { dataStore, settingsStore };

// 데이터 연결: 설치형은 투네이션 서버(기본: 개발 서버), 웹(개발용)과 '예시 데이터로 체험'은 목업
const backend = dataSource === 'server' && desktop?.server ? new ServerBackend(dataStore, desktop.server) : new MockBackend(dataStore);
const updateSettings = (patch: Partial<Settings>) => settingsStore.set(patch);
const api = Object.assign(backend, { updateSettings }) as unknown as Api;
// bind: 컴포넌트에서 api.method를 떼어 써도 동작하도록 (상속한 메서드 포함)
for (let proto = Object.getPrototypeOf(backend); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === 'constructor' || Object.prototype.hasOwnProperty.call(api, key)) continue;
    const fn = (backend as unknown as Record<string, unknown>)[key];
    if (typeof fn === 'function') (api as unknown as Record<string, unknown>)[key] = fn.bind(backend);
  }
}
// 목업(체험)은 로그인 화면 없이 바로 예시 데이터로 들어간다. 서버는 저장된 로그인이 있으면 자동으로 들어간다
backend.boot(true);

export { api };
