import Typography from '@mui/material/Typography';
import { type ReactNode, type Ref } from 'react';
import { letraDoTitulo } from './temas';

/** Título grande. */
export function Titulo({ children, tamanho = 44, id, ref, h1 }: { children: ReactNode; tamanho?: number; id?: string; ref?: Ref<HTMLHeadingElement>; h1?: boolean }) {
  return (
    <Typography component={h1 ? 'h1' : 'h2'} id={id} ref={ref} tabIndex={ref ? -1 : undefined} sx={{ ...letraDoTitulo, fontSize: `clamp(${Math.round(tamanho * 0.72)}px, 3.6vw, ${tamanho}px)`, textWrap: 'balance', overflowWrap: 'anywhere', outline: 'none' }}>
      {children}
    </Typography>
  );
}
