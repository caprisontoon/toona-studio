// 화면 언어 목록 (타입·이름만: 메인 프로세스 타입 검사에서도 읽는다)
export type Lang = 'ko' | 'en' | 'ja' | 'zh-TW' | 'zh-CN';

/** 언어 이름은 그 언어로 적는다 (번역하지 않음: 이 파일은 문구 모으기에서 빠진다) */
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'ko', label: '한국어' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'zh-TW', label: '繁體中文' },
  { id: 'zh-CN', label: '简体中文' },
];

export const isLang = (v: unknown): v is Lang => LANGUAGES.some((l) => l.id === v);
