// 데이터 저장소만 따로 둔다 (서버 연결 없이). 위젯 화면(OBS 브라우저 소스, src/overlay)은 이것만 쓰고,
// 편집기는 state/app.ts가 여기에 서버·목업 연결을 붙인다.
import { initialData } from '../api/mock';
import type { Settings } from '../types';
import { DEFAULT_SETTINGS, type RemoteData } from './data';
import { createStore } from './store';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* noop */
  }
}

const SETTINGS_KEY = 'toona.studio.settings';
export const dataStore = createStore<RemoteData>(initialData());
export const settingsStore = createStore<Settings>(load(SETTINGS_KEY, DEFAULT_SETTINGS));
settingsStore.subscribe(() => save(SETTINGS_KEY, settingsStore.get()));
