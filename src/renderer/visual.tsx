import Typography from '@mui/material/Typography';
import { type ReactNode, type Ref } from 'react';
import { titleFont } from './themes';

/** Large title. */
export function Heading({ children, size = 44, id, ref, h1 }: { children: ReactNode; size?: number; id?: string; ref?: Ref<HTMLHeadingElement>; h1?: boolean }) {
  return (
    <Typography component={h1 ? 'h1' : 'h2'} id={id} ref={ref} tabIndex={ref ? -1 : undefined} sx={{ ...titleFont, fontSize: `clamp(${Math.round(size * 0.72)}px, 3.6vw, ${size}px)`, textWrap: 'balance', overflowWrap: 'anywhere', outline: 'none' }}>
      {children}
    </Typography>
  );
}
