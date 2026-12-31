// 아이콘 하나를 그린다. 꺼짐(선)·켜짐(채움) 모양을 함께 넣어 두고, 어느 쪽을 보일지는 CSS(icons.css)가 정한다.
// 버튼에 이미 붙어 있는 aria-pressed·aria-checked·aria-current·disabled를 CSS가 읽으므로,
// 화면 코드는 상태를 아이콘에 따로 넘기지 않아도 된다. 버튼 밖에서는 active로 직접 정한다.
import { memo, useId, type SVGProps } from 'react';
import { GLYPHS, type Glyph as GlyphShape, type GlyphName } from './glyphs';
import './icons.css';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref' | 'name' | 'fill' | 'strokeWidth'> {
  size?: number | string;
  /** 버튼 상태와 관계없이 켜짐(true)·꺼짐(false) 모양으로 고정 */
  active?: boolean;
}
export type IconType = React.ComponentType<IconProps>;

/** 선 굵기와, 겹친 덩어리 사이 틈 (24칸 기준) */
const STROKE = 1.9;
const GAP = 2.6;
const SLASH = <path d="M4 4l16 16" />;

const Glyph = memo(function Glyph({ name, size = 24, active, className = '', ...rest }: IconProps & { name: GlyphName }) {
  const { back, tail, body, cut, line, slash } = GLYPHS[name] as GlyphShape;
  const id = useId().replace(/:/g, '');
  const behind = `ti-b${id}`;
  const front = `ti-f${id}`;
  const open = `ti-o${id}`;
  // 앞 조각 둘레를 넓게 지워 뒤 조각과 사이에 틈을 만든다 (로고의 두 원 사이 틈)
  const lineGap = (
    <g fill="none" strokeWidth={STROKE + GAP}>
      {body && line}
      {slash && SLASH}
    </g>
  );
  const box = <rect width="24" height="24" fill="#fff" stroke="none" />;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      data-active={active}
      className={`ti ${className}`}
      {...rest}
    >
      <defs>
        <mask id={behind} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          {box}
          <g fill="#000" stroke="#000" strokeWidth={STROKE + GAP}>{body}</g>
          <g stroke="#000">{lineGap}{!body && back && <g fill="none" strokeWidth={STROKE + GAP}>{line}</g>}</g>
        </mask>
        <mask id={front} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          {box}
          <g stroke="#000">{lineGap}</g>
        </mask>
        <mask id={open} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          {box}
          <g stroke="#000" color="#000" strokeWidth={STROKE}>{lineGap}{cut}</g>
        </mask>
      </defs>
      <g mask={`url(#${behind})`} className="ti-behind">
        {back && <g className="ti-back" stroke="none">{back}</g>}
        {tail && <g className="ti-tail">{tail}</g>}
      </g>
      <g mask={`url(#${front})`} className="ti-off">
        {body && <g className="ti-shell">{body}</g>}
        {cut}
      </g>
      <g mask={`url(#${open})`} className="ti-on">{body}</g>
      <g className="ti-line">{line}{slash && SLASH}</g>
    </svg>
  );
});

/** 이름으로 아이콘 컴포넌트를 만든다 */
export function icon(name: GlyphName): IconType {
  const C = (props: IconProps) => <Glyph name={name} {...props} />;
  C.displayName = `Icon(${name})`;
  return C;
}
