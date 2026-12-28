import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { shortDate } from '../shared/text';
import { outdated, itemsOf, otherPromptLanguage, status, textOf, valueFor, type ItemKind } from '../shared/confirmation';
import { CHOICES, PROMPT_LANGUAGES, type Archived, type Deliverable, type Draft } from '../shared/types';
import { AnalysisNotice, outlineColorOf } from './AnalysisNotice';
import { VoiceButton } from './VoiceButton';
import { Confirmation } from './Confirmation';
import { Images, imageCount, useImages, type ImageList } from './Images';
import { CopyButton, MainButton, Field, RequestField, card, ErrorBox, Waiting, NoContext } from './parts';
import type { AppUI } from './useApp';
import { fonts } from './themes';
import { Heading } from './visual';

// With the project sidebar, the notes column only fits from this width on.
const WIDE = '@media (min-width: 1080px)';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Typography variant="h3" component="h2" sx={{ mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  );
}

const Collapsed = styled('details')({
  marginBottom: 16,
  '& summary': { fontSize: 15, fontWeight: 600, minHeight: 32, cursor: 'pointer' },
});

const RecentItem = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  width: '100%',
  minHeight: 44,
  padding: 0,
  border: 0,
  borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  '&:hover span:first-of-type': { textDecoration: 'underline', textUnderlineOffset: 4 },
}));

const LABELS: Record<ItemKind, { title: string; yes: string; no: string; justPrompt: string }> = {
  question: { title: 'Questions', yes: 'Yes', no: 'No', justPrompt: 'Other' },
  assumption: { title: 'Assumptions', yes: 'Yes', no: 'No', justPrompt: 'Corrected' },
  suggestion: { title: 'Suggestions', yes: 'Included', no: 'Left out', justPrompt: 'Edited' },
};

/** After generating: each item goes back to the side with the answer given. */
function AnsweredList({ r, kind }: { r: Draft; kind: ItemKind }) {
  const items = itemsOf(r).filter((i) => i.kind === kind);
  if (!items.length) return null;
  const label = LABELS[kind];
  return (
    <Collapsed>
      <summary>{label.title}  ({items.length})</summary>
      {items.map((item) => {
        const value = r.answers[item.id]?.value;
        const text = valueFor(r, item);
        const answer =
          text === null ? 'Not answered'
          : kind === 'question' ? text
          : value === 'free' ? `${label.justPrompt}: ${text}`
          : (value === 'no' ? label.no : label.yes);
        return (
          <Box key={item.id} sx={{ mt: 1, overflowWrap: 'anywhere' }}>
            <Typography color="textSecondary" sx={{ fontSize: 14 }}>{textOf(r, item)}</Typography>
            <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{answer}</Typography>
          </Box>
        );
      })}
    </Collapsed>
  );
}

/** The latest requests of this project. The full history opens in its own window. */
function RecentList({ t }: { t: AppUI }) {
  const [items, setItems] = useState<Archived[]>([]);
  const folder = t.project!.folder;
  useEffect(() => {
    let current = true;
    void window.wishPrompt.history(folder).then((r) => { if (current) setItems(r.ok ? r.data.slice(0, 3) : []); });
    return () => { current = false; };
  }, [folder, t.draft?.id]);
  if (!items.length) return null;
  return (
    <Box component="section" aria-label="Recent requests">
      <Typography component="h3" color="textSecondary" sx={{ fontSize: 14, mb: 0.5 }}>Recent requests</Typography>
      {items.map((i) => (
        <RecentItem key={i.id} type="button" title="Open the history" onClick={() => void t.openHistory()}>
          <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0 }}>{i.request}</Typography>
          <Box component="span" sx={{ color: 'text.secondary', fontSize: 14 }}>{shortDate(i.archivedAt)}</Box>
        </RecentItem>
      ))}
    </Box>
  );
}

const KINDS: Record<Deliverable, string> = { code: 'Code', image: 'Image', video: 'Video', document: 'Document', other: 'Other' };

const Kind = styled('button')(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 40,
  padding: '0 14px',
  border: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  borderRadius: 10,
  background: 'none',
  color: (theme.vars ?? theme).palette.text.secondary,
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  '&:hover:not(:disabled)': { background: 'var(--highlight)' },
  '&:disabled': { cursor: 'default', opacity: 0.6 },
  '&[aria-pressed=true]': { borderColor: 'var(--mark)', boxShadow: 'inset 0 0 0 1px var(--mark)', color: (theme.vars ?? theme).palette.text.primary },
}));

const Mark = () => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--mark)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4 12.5 5.500 5.500L20 7" /></svg>;

/** One or more types. With none selected, automatic applies. */
function TypePicker({ t }: { t: AppUI }) {
  const choice = t.draft?.choice ?? [];
  const buttonStyle = (kind: (typeof CHOICES)[number] | null, marked: boolean, name: string, hint: string) => (
    <Kind key={name} type="button" aria-pressed={marked} disabled={!!t.task} title={hint} onClick={() => t.chooseType(kind)}>{marked && <Mark />}{name}</Kind>
  );
  return (
    <Box role="group" aria-label="Result type" sx={{ flex: '1 0 100%', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {buttonStyle(null, !choice.length, 'Auto', 'The AI works out the type from your request.')}
      {CHOICES.map((e) => buttonStyle(e, choice.includes(e), KINDS[e], 'You can pick more than one.'))}
    </Box>
  );
}

/** After the request is read: the type in effect, so the person notices if the AI got it wrong. */
function UsedKind({ r }: { r: Draft }) {
  if (!r.deliverables?.length) return null;
  const kinds = r.deliverables.map((e) => KINDS[e]).join(' + ');
  return <Typography color="textSecondary" sx={{ fontSize: 14 }}>{r.choice?.length ? `Type: ${kinds}` : `Type: ${kinds} (auto)`}</Typography>;
}

function StartScreen({ t }: { t: AppUI }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3, width: '100%', maxWidth: 880, mx: 'auto', pt: 'max(0px, 9vh - 24px)' }}>
      <Heading>{t.justPrompt ? 'What do you want to create?' : 'What do you want to change?'}</Heading>
      <Box component="section" aria-label="Request">
        <Box sx={{ bgcolor: 'background.paper', borderRadius: 1.5, boxShadow: 'var(--glow)' }}>
          <RequestField t={t} sx={{ fontSize: 21, lineHeight: 1.45, minHeight: 130, maxHeight: '38vh', p: '22px 26px 12px', '&:focus-visible': { outline: 'none' } }} />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, p: '10px 14px 14px 18px', borderRadius: '0 0 18px 18px', ':focus-visible + &': { boxShadow: 'inset 0 -2px 0 0 var(--mui-palette-text-primary)' } }}>
            <TypePicker t={t} />
            <VoiceButton t={t} />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, ml: 'auto' }}>
              <Typography color="textSecondary" sx={{ fontSize: 13, '@media (max-width: 900px)': { display: 'none' } }}>Ctrl+Enter</Typography>
              <MainButton disabled={!t.canRefine} onClick={t.refine} title="Ctrl+Enter">Refine</MainButton>
            </Box>
          </Box>
        </Box>
      </Box>
      {!t.task && t.known && <RecentList t={t} />}
    </Box>
  );
}

/** Each request action has its own color, quieter than the next step's. */
const tone = (color: '--new-button' | '--edit-button') => ({ '&:not(.Mui-disabled)': { color: `var(${color})`, bgcolor: `color-mix(in srgb, var(${color}) 18%, transparent)`, '&:hover': { bgcolor: `color-mix(in srgb, var(${color}) 30%, transparent)` } } });

function SentRequest({ t }: { t: AppUI }) {
  const { request } = t.draft!;
  return (
    <Box component="section" aria-label="Your request" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
      {/* Nine full lines before scrolling. */}
      <Box sx={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 1 }}>
      <Typography tabIndex={request.length > 300 ? 0 : undefined} sx={{ minWidth: 0, lineHeight: '24px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 216, overflow: 'auto', pr: 1 }}>
        {request}
      </Typography>
      <UsedKind r={t.draft!} />
      </Box>
      <Box sx={{ display: 'grid', gap: 1, ml: 'auto', alignSelf: 'flex-start' }}>
        <Button disabled={!!t.task} sx={tone('--new-button')} title="Start a blank request. This one goes to the history." onClick={() => void t.changeRequest(false)}>New</Button>
        <Button disabled={!!t.task} sx={tone('--edit-button')} title="Edit the text and get new questions. Your current answers go to the history." onClick={() => void t.changeRequest(true)}>Edit my prompt</Button>
      </Box>
    </Box>
  );
}

function ResultView({ t, images }: { t: AppUI; images: ImageList }) {
  const r = t.draft!;
  const version = r.versions.at(-1)!;
  const old = outdated(r);
  const promptLanguage = otherPromptLanguage(r, t.promptLanguage);
  const { missing, total } = status(r);
  const attach = images.selection.length;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <Box component="section" aria-labelledby="result-title" sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
      <Heading id="result-title" ref={title} size={28}>{version.title}</Heading>
      {(old || promptLanguage) && (
        <Box role="status" sx={{ ...card, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, p: 1.5, pl: 2 }}>
          <Typography sx={{ flex: 1, minWidth: 220 }}>{old
            ? <><strong>Prompt out of date.</strong> {missing ?? 'You changed answers after generating it.'}</>
            : `This prompt is in ${PROMPT_LANGUAGES[promptLanguage!]}, and you chose ${PROMPT_LANGUAGES[t.promptLanguage]}.`}</Typography>
          <Button disabled={!!missing} onClick={t.generate}>{old ? 'Generate again' : `Generate in ${PROMPT_LANGUAGES[t.promptLanguage]}`}</Button>
        </Box>
      )}
      {/* Short glow: the one from the start screen would stain the title just above. */}
      <Box sx={{ borderRadius: 1.5, boxShadow: 'var(--short-glow)', bgcolor: 'background.paper' }}>
        <Field aria-label="Finished prompt, editable" value={version.text} onChange={(e) => t.editText(e.target.value)} spellCheck={false} sx={{ fontFamily: fonts.code, fontSize: 15, lineHeight: 1.7, minHeight: 200, p: '24px 28px' }} />
      </Box>
      <Box sx={{ position: 'sticky', bottom: 0, zIndex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, pt: 4, pb: 1.75, mt: -2, background: 'linear-gradient(transparent, var(--mui-palette-background-default) 28px)' }}>
        <CopyButton large t={t} text={version.text} reminder={attach ? (attach === 1 ? 'Attach the image too.' : `Attach the ${attach} images too.`) : ''} />
        {total > 0 && <Button onClick={t.changeAnswers}>Change answers</Button>}
        {/* The prompt can be long: without this, the images box would be out of sight. */}
        {images.list.length > 0 && <Button onClick={images.show}>{`See ${imageCount(images.list.length)}`}</Button>}
        {/* Ends where the prompt text ends, not at the edge of the box. */}
        <Typography color="textSecondary" data-effort sx={{ ml: 'auto', pr: '28px', fontSize: 14 }}>{version.destination === 'external' ? 'To paste into another tool' : `Suggested effort: ${version.suggested_effort}`}</Typography>
      </Box>
    </Box>
  );
}

function Generated({ t }: { t: AppUI }) {
  const images = useImages(t);
  return (
    <>
      <ResultView t={t} images={images} />
      <Images t={t} images={images} />
    </>
  );
}

/** After generating: the answers, the notices and the terms sit next to the prompt. */
function SidePanel({ r }: { r: Draft }) {
  const notices = r.interpretation?.notices ?? [];
  const version = r.versions.at(-1);
  return (
    <Box component="aside" aria-label="Notes" sx={{ p: 3, [WIDE]: { pl: 1 } }}>
      {(['question', 'assumption', 'suggestion'] as const).map((kind) => <AnsweredList key={kind} r={r} kind={kind} />)}
      {notices.length > 0 && <Section title="Good to know">{notices.map((a) => <Typography key={a} sx={{ mb: 1 }}>{a}</Typography>)}</Section>}
      {version && version.terms_used.length > 0 && (
        <Section title="Terms used">
          {version.terms_used.map((v) => (
            <Box key={v.term} sx={{ mb: 1.5 }}>
              <Chip label={v.term} size="small" sx={{ borderRadius: '6px', bgcolor: 'var(--highlight)', fontWeight: 600 }} />
              <Typography color="textSecondary" sx={{ mt: 0.5, fontSize: 13 }}>{v.reason}</Typography>
            </Box>
          ))}
        </Section>
      )}
    </Box>
  );
}

export function MainView({ t }: { t: AppUI }) {
  const project = t.project!;
  const r = t.draft!;
  const confirming = !t.task && !!r.interpretation && (r.versions.length === 0 || t.reviewing);
  const generated = !t.task && r.versions.length > 0 && !t.reviewing;
  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
      <Box component="header" data-state={t.analysisCheck?.state} sx={{ m: 1, mb: 0, px: 2, py: 0.75, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 0.5, border: 2, borderColor: outlineColorOf(t.analysisCheck), borderRadius: 1 }}>
        <Typography variant="h1" noWrap title={t.justPrompt ? undefined : (project.context?.summary ?? project.folder)} sx={{ maxWidth: '100%' }}>{project.name}</Typography>
        <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>{t.justPrompt ? <Typography color="textSecondary" sx={{ fontSize: 14 }}>No project. Only what you write or say counts.</Typography> : <AnalysisNotice t={t} />}</Box>
        <Box sx={{ display: 'flex', gap: 1, ml: 'auto' }}>
          {project.context && <Button variant="text" disabled={!!t.task} onClick={() => void t.openContext()}>View context</Button>}
          <Button variant="text" disabled={!!t.task} onClick={() => void t.openHistory()}>History</Button>
        </Box>
      </Box>

      {/* The scroll padding keeps the fixed footer from covering the focused item. */}
      <Box sx={{ minHeight: 0, overflow: 'auto', scrollPaddingBlock: '16px 104px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', [WIDE]: { alignContent: 'stretch', gridTemplateColumns: generated ? 'minmax(0, 1fr) 300px' : 'minmax(0, 1fr)' } }}>
        <Box component="main" sx={{ containerType: 'inline-size', p: 3, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2.5, alignContent: 'start', width: '100%', maxWidth: 1240, mx: 'auto' }}>
          <ErrorBox t={t} />
          {r.interpretation ? <SentRequest t={t} /> : <StartScreen t={t} />}
          {t.task && <Box sx={{ ...card, width: '100%', maxWidth: 880, mx: 'auto' }}><Waiting t={t} /></Box>}
          {!t.known && !t.task && <Box sx={{ ...card, width: '100%', maxWidth: 880, mx: 'auto' }}><NoContext t={t} /></Box>}
          {confirming && <Confirmation t={t} />}
          {generated && <Generated key={`${r.id} ${r.versions.length}`} t={t} />}
        </Box>
        {generated && <SidePanel r={r} />}
      </Box>
    </Box>
  );
}
