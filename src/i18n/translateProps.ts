// JSX를 만들 때 화면 문구 바꾸기 (jsx-runtime.ts가 부른다)
// - 자식 글자: 글자·숫자만 섞인 자식 묶음은 이어 붙여 무늬로 먼저 맞춰 보고, 안 맞으면 글자 조각마다
// - translate="no"가 붙은 요소는 건드리지 않는다 (사용자가 쓴 글)
// - HTML 요소의 title · placeholder · aria-label · alt (컴포넌트 속성은 건드리지 않는다: 값이 이름표가 아닌 데이터일 수 있다. 결국 HTML 요소로 그릴 때 바뀐다)
import { tr, translating } from './index';

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'] as const;
const HAN = /[가-힣]/;

function children(c: unknown): unknown {
  if (typeof c === 'string') return tr(c);
  if (!Array.isArray(c)) return c;
  if (!c.some((x) => typeof x === 'string' && HAN.test(x))) return c;
  if (c.every((x) => typeof x === 'string' || typeof x === 'number')) {
    const joined = c.join('');
    const t = tr(joined);
    if (t !== joined) return t;
  }
  return c.map((x) => (typeof x === 'string' ? tr(x) : x));
}

export function translateProps(type: unknown, props: Record<string, unknown> | null | undefined) {
  if (!props || !translating()) return props;
  // translate="no": 사용자가 쓴 글(닉네임·채팅·후원 메시지·장면 이름)은 번역하지 않는다
  if (props.translate === 'no') return props;
  let next: Record<string, unknown> | null = null;
  if ('children' in props) {
    const c = children(props.children);
    if (c !== props.children) next = { ...props, children: c };
  }
  if (typeof type === 'string') {
    for (const a of ATTRS) {
      const v = props[a];
      if (typeof v === 'string' && HAN.test(v)) {
        const t = tr(v);
        if (t !== v) (next ??= { ...props })[a] = t;
      }
    }
  }
  return next ?? props;
}
