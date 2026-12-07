// JSX 런타임: React 것을 그대로 쓰되, 만들 때 화면 문구를 고른 언어로 바꾼다 (vite.config.ts jsxImportSource)
import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from 'react/jsx-runtime';
import { translateProps } from './translateProps';

export { Fragment };
type Props = Record<string, unknown>;
export function jsx(type: never, props: Props, key?: never) {
  return reactJsx(type, translateProps(type, props) as never, key);
}
export function jsxs(type: never, props: Props, key?: never) {
  return reactJsxs(type, translateProps(type, props) as never, key);
}
