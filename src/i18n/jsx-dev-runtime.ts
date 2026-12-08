// 개발 서버용 JSX 런타임 (jsx-runtime.ts와 같은 일)
import { Fragment, jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime';
import { translateProps } from './translateProps';

export { Fragment };
type Props = Record<string, unknown>;
export function jsxDEV(type: never, props: Props, key: never, isStatic: boolean, source: never, self: never) {
  return reactJsxDEV(type, translateProps(type, props) as never, key, isStatic, source, self);
}
