import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import type { ProjectImage } from '../shared/types';
import { card } from './parts';
import type { AppUI } from './useApp';

export const imageCount = (n: number) => n === 1 ? '1 image' : `${n} images`;

export function useImages(t: AppUI) {
  const [list, setListing] = useState<ProjectImage[]>([]);
  const [outside, setOutside] = useState<number[]>([]);
  const frame = useRef<HTMLHeadingElement>(null);
  const { images } = t;
  useEffect(() => {
    let current = true;
    void images().then((i) => { if (current) setListing(i); });
    return () => { current = false; };
  }, [images]);
  return {
    list, frame,
    selection: list.map((i) => i.number).filter((n) => !outside.includes(n)),
    toggle: (n: number) => setOutside((f) => (f.includes(n) ? f.filter((x) => x !== n) : [...f, n])),
    show() {
      frame.current?.scrollIntoView({ block: 'start' });
      frame.current?.focus({ preventScroll: true });
    },
  };
}
export type ImageList = ReturnType<typeof useImages>;

export function Images({ t, images }: { t: AppUI; images: ImageList }) {
  const { list, selection } = images;
  const [copying, setCopying] = useState(false);
  if (!list.length) return null;
  return (
    <Box component="section" aria-labelledby="images-title" sx={card}>
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h2" id="images-title" ref={images.frame} tabIndex={-1} sx={{ outline: 'none' }}>Images to attach</Typography>
        <Typography color="textSecondary" sx={{ mt: 0.5 }}>Paste the prompt into the chat first. Then copy or drag the images: the selected ones go together.</Typography>
      </Box>
      <Box
        draggable={selection.length > 0}
        onDragStart={(e) => {
          // Windows does the dragging, with real files.
          e.preventDefault();
          void t.dragImages(selection);
        }}
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: 1.5, p: 2, cursor: selection.length ? 'grab' : 'default' }}
      >
        {list.map((i) => {
          const selected = selection.includes(i.number);
          return (
            <Box key={i.number} component="label" title={i.filePath} sx={{ display: 'grid', gap: 1, p: 1, minWidth: 0, border: 1, borderColor: selected ? 'text.secondary' : 'divider', borderRadius: 1, cursor: 'inherit', '&:focus-within': { outline: '2px solid', outlineColor: 'text.primary', outlineOffset: 2 } }}>
              <Box sx={{ height: 96, display: 'grid', placeItems: 'center', overflow: 'hidden', bgcolor: 'background.default', borderRadius: 1, opacity: selected ? 1 : 0.45 }}>
                {i.thumbnail
                  ? <Box component="img" src={i.thumbnail} alt="" draggable={false} sx={{ maxWidth: '100%', maxHeight: 96, display: 'block' }} />
                  : <Typography color="textSecondary" sx={{ fontSize: 13 }}>No preview</Typography>}
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, minHeight: 28 }}>
                <Box component="input" type="checkbox" checked={selected} onChange={() => images.toggle(i.number)} sx={{ width: 18, height: 18, m: 0, flex: 'none', accentColor: 'var(--mui-palette-text-secondary)' }} />
                <Typography sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>{i.number}. {i.filePath.split('/').at(-1)}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, p: 1.5, pl: 2, borderTop: 1, borderColor: 'divider' }}>
        <Typography role="status" color="textSecondary" sx={{ flex: 1, minWidth: 180, fontSize: 13 }}>
          {selection.length === list.length ? imageCount(list.length) : `${selection.length} of ${imageCount(list.length)}`}. These are copies; the originals don't change.
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, ml: 'auto' }}>
          <Button
            disabled={!selection.length || copying}
            onClick={async () => {
              setCopying(true);
              await t.copyImages(selection);
              setCopying(false);
            }}
          >
            Copy images
          </Button>
          <Button disabled={!selection.length} onClick={() => void t.openImages(selection)}>Open folder with the copies</Button>
        </Box>
      </Box>
    </Box>
  );
}
