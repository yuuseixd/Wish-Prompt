import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { tr } from '../shared/lingua';
import type { Imagem } from '../shared/tipos';
import { cartao } from './pecas';
import type { AppUI } from './usarApp';

export const quantas = (n: number) => tr(n === 1 ? '1 imagem' : '{n} imagens', { n });

export function usarImagens(t: AppUI) {
  const [lista, setLista] = useState<Imagem[]>([]);
  const [fora, setFora] = useState<number[]>([]);
  const quadro = useRef<HTMLHeadingElement>(null);
  const { imagens } = t;
  useEffect(() => {
    let atual = true;
    void imagens().then((i) => { if (atual) setLista(i); });
    return () => { atual = false; };
  }, [imagens]);
  return {
    lista, quadro,
    marcadas: lista.map((i) => i.numero).filter((n) => !fora.includes(n)),
    alternar: (n: number) => setFora((f) => (f.includes(n) ? f.filter((x) => x !== n) : [...f, n])),
    mostrar() {
      quadro.current?.scrollIntoView({ block: 'start' });
      quadro.current?.focus({ preventScroll: true });
    },
  };
}
export type ListaDeImagens = ReturnType<typeof usarImagens>;

export function Imagens({ t, imagens }: { t: AppUI; imagens: ListaDeImagens }) {
  const { lista, marcadas } = imagens;
  const [copiando, setCopiando] = useState(false);
  if (!lista.length) return null;
  return (
    <Box component="section" aria-labelledby="titulo-imagens" sx={cartao}>
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h2" id="titulo-imagens" ref={imagens.quadro} tabIndex={-1} sx={{ outline: 'none' }}>{tr('Imagens para anexar')}</Typography>
        <Typography color="textSecondary" sx={{ mt: 0.5 }}>{tr('Cole primeiro o prompt na conversa. Depois copie ou arraste as imagens: as marcadas vão todas juntas.')}</Typography>
      </Box>
      <Box
        draggable={marcadas.length > 0}
        onDragStart={(e) => {
          // Quem arrasta é o Windows, com arquivos de verdade.
          e.preventDefault();
          void t.arrastarImagens(marcadas);
        }}
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 1.5, p: 2, cursor: marcadas.length ? 'grab' : 'default' }}
      >
        {lista.map((i) => {
          const marcada = marcadas.includes(i.numero);
          return (
            <Box key={i.numero} component="label" title={i.caminho} sx={{ display: 'grid', gap: 1, p: 1, minWidth: 0, border: 1, borderColor: marcada ? 'text.secondary' : 'divider', borderRadius: 1, cursor: 'inherit', '&:focus-within': { outline: '2px solid', outlineColor: 'text.primary', outlineOffset: 2 } }}>
              <Box sx={{ height: 96, display: 'grid', placeItems: 'center', overflow: 'hidden', bgcolor: 'background.default', borderRadius: 1, opacity: marcada ? 1 : 0.45 }}>
                {i.miniatura
                  ? <Box component="img" src={i.miniatura} alt="" draggable={false} sx={{ maxWidth: '100%', maxHeight: 96, display: 'block' }} />
                  : <Typography color="textSecondary" sx={{ fontSize: 13 }}>{tr('Sem prévia')}</Typography>}
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, minHeight: 28 }}>
                <Box component="input" type="checkbox" checked={marcada} onChange={() => imagens.alternar(i.numero)} sx={{ width: 18, height: 18, m: 0, flex: 'none', accentColor: 'var(--mui-palette-text-secondary)' }} />
                <Typography sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>{i.numero}. {i.caminho.split('/').at(-1)}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, p: 1.5, pl: 2, borderTop: 1, borderColor: 'divider' }}>
        <Typography role="status" color="textSecondary" sx={{ flex: 1, minWidth: 180, fontSize: 13 }}>
          {marcadas.length === lista.length ? quantas(lista.length) : tr('{n} de {imagens}', { n: marcadas.length, imagens: quantas(lista.length) })}. {tr('São cópias; os originais não mudam.')}
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, ml: 'auto' }}>
          <Button
            disabled={!marcadas.length || copiando}
            onClick={async () => {
              setCopiando(true);
              await t.copiarImagens(marcadas);
              setCopiando(false);
            }}
          >
            {tr('Copiar imagens')}
          </Button>
          <Button disabled={!marcadas.length} onClick={() => void t.abrirImagens(marcadas)}>{tr('Abrir pasta com as cópias')}</Button>
        </Box>
      </Box>
    </Box>
  );
}
