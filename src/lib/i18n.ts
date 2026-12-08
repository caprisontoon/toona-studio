// 예전 번역 함수 자리 (리모컨에서 옮겨 온 것). 이제 화면 언어는 src/i18n이 맡는다.
// JSX 글자는 자동으로 바뀌므로 보통은 이 함수가 필요 없다. JSX가 아닌 곳(창 제목 등)에 쓸 문구만 t()로 감싼다.
import { tr } from '../i18n';

export function useT() {
  return (text: string) => tr(text);
}
