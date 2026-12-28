import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, type ReactNode } from 'react';
import { extraPending, itemsOf, languageOf, questionsOf, remaining, status, type Item } from '../shared/confirmation';
import { PROMPT_LANGUAGES, type Suggestion, type Question } from '../shared/types';
import { MainButton } from './parts';
import type { AppUI } from './useApp';
import { titleFont } from './themes';

/** From this width on, the count and the notices move to a column on the side. */
const WIDE = '@media (min-width: 1080px)';

const Row = styled('fieldset')(({ theme }) => ({
  border: 0,
  margin: 0,
  minWidth: 0,
  padding: '14px 0',
  '& + &': { borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}` },
  // Without the float, the browser draws the legend on top of the divider.
  '& legend': { float: 'left', width: '100%', padding: 0 },
  '& legend + *': { clear: 'both' },
}));

/** Text on one side and three buttons on the other, as in assumptions and suggestions. */
const DoubleRow = styled(Row)({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '4px 20px',
  alignItems: 'center',
  '& legend': { display: 'contents' },
  '& .wide': { gridColumn: '1 / -1' },
  // Measures the space of the card, not of the window.
  '@container (min-width: 700px)': {
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    '& .options': { gridColumn: 2, gridRow: 1, flexWrap: 'nowrap' },
  },
});

/** One option. Its look depends on where it is: cards in questions, a strip of three buttons in decisions. */
const Label = styled('label')(({ theme }) => {
  const { text, background } = (theme.vars ?? theme).palette;
  return {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    padding: '8px 14px',
    fontWeight: 600,
    lineHeight: 1.35,
    cursor: 'pointer',
    borderRadius: theme.shape.borderRadius,
    '& input': { position: 'absolute', inset: 0, margin: 0, opacity: 0, cursor: 'pointer' },
    '& .letter': { minWidth: 18, textAlign: 'center', color: text.secondary },
    '&:has(:focus-visible)': { outline: `2px solid ${text.primary}`, outlineOffset: 2 },
    // Selected: ✓ mark and outline, besides the color.
    '.cards &': { minHeight: 58, backgroundColor: background.paper, boxShadow: 'inset 0 0 0 1px var(--mui-palette-divider)', '&:hover': { backgroundColor: 'var(--highlight)' } },
    '.cards &:has(:checked)': { color: text.primary, backgroundColor: `color-mix(in srgb, var(--mark) 13%, ${background.paper})`, boxShadow: 'inset 0 0 0 2px var(--mark)' },
    '.options &': { minHeight: 40, padding: '6px 14px', justifyContent: 'center', fontSize: 14, color: text.secondary, '&:hover': { color: text.primary } },
    '.options &:has(:checked)': { backgroundColor: text.primary, color: background.default },
    '&:has(:checked) .letter': { color: 'inherit' },
  };
});

const FreeField = styled('textarea')(({ theme }) => ({
  display: 'block',
  width: '100%',
  marginTop: 4,
  padding: '10px 12px',
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
  background: (theme.vars ?? theme).palette.background.paper,
  color: 'inherit',
  font: 'inherit',
  fontSize: 15,
  resize: 'none',
  fieldSizing: 'content',
}));

const Badge = styled('span')(({ theme }) => ({
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: 4,
  padding: '0 6px',
  fontSize: 12,
  fontWeight: 400,
  whiteSpace: 'nowrap',
}));

const secondary = { color: 'text.secondary', fontSize: 14 };

function OptionCard(p: { name: string; selected: boolean; onMark: () => void; letter?: string; width?: number; children: ReactNode }) {
  return (
    <Label sx={{ minWidth: p.width }}>
      <input type="radio" name={p.name} checked={p.selected} onChange={p.onMark} />
      {(p.letter || p.selected) && <span className="letter" aria-hidden="true">{p.selected ? '✓' : p.letter}</span>}
      {p.children}
    </Label>
  );
}

function FreeText({ t, id, label }: { t: AppUI; id: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const answer = t.draft!.answers[id];
  return (
    <Box component="label" className="wide" sx={{ display: 'block', mt: 1.25 }}>
      <Box component="span" sx={secondary}>{label}</Box>
      <FreeField ref={ref} id={`free-${id}`} rows={1} value={answer?.text ?? ''} onChange={(e) => t.submitAnswers({ [id]: { value: 'free', text: e.target.value } })} />
    </Box>
  );
}

/** Marks an answer without losing the text already typed in the item. */
function tick(t: AppUI, id: string, value: string, initialText = '') {
  const previous = t.draft!.answers[id]?.text;
  const text = previous ?? (value === 'free' ? initialText : undefined);
  t.submitAnswers({ [id]: text === undefined ? { value } : { value, text } });
  if (value === 'free') requestAnimationFrame(() => document.getElementById(`free-${id}`)?.focus());
}

function QuestionRow({ t, item, question }: { t: AppUI; item: Item; question: Question }) {
  const value = t.draft!.answers[item.id]?.value;
  const glyphs = 'ABCD';
  return (
    <Row>
      <Typography component="legend" sx={{ mb: 1.25, fontSize: 16, fontWeight: 600 }}>{item.n}. {question.text}</Typography>
      <Box className="cards" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 1 }}>
        {question.choices.map((o, i) => (
          <OptionCard key={i} name={item.id} letter={glyphs[i]} selected={value === String(i)} onMark={() => tick(t, item.id, String(i))}>
            {o}
            {i === question.recommendedOption && <Badge>Recommended</Badge>}
          </OptionCard>
        ))}
        <OptionCard name={item.id} letter={glyphs[question.choices.length]} selected={value === 'free'} onMark={() => tick(t, item.id, 'free')}>Other</OptionCard>
      </Box>
      {question.recommendedOption >= 0 && <Typography sx={{ ...secondary, mt: 1 }}>{`I recommend ${glyphs[question.recommendedOption]!}: ${question.reason}`}</Typography>}
      {value === 'free' && <FreeText t={t} id={item.id} label="Your answer" />}
    </Row>
  );
}

const BUTTONS = {
  assumption: [['yes', 'Yes', 86], ['no', 'No', 86], ['free', 'Correct', 116]],
  suggestion: [['yes', 'Include', 112], ['no', 'Leave out', 140], ['free', 'Edit', 106]],
} as const;

function DecisionRow({ t, item, text, suggestion }: { t: AppUI; item: Item & { kind: 'assumption' | 'suggestion' }; text: string; suggestion?: Suggestion }) {
  const value = t.draft!.answers[item.id]?.value;
  const refused = value === 'no';
  return (
    <DoubleRow>
      <legend>
        <Typography component="span" sx={refused ? { textDecoration: 'line-through', color: 'text.secondary' } : undefined}>
          {item.n}. {text} {suggestion?.recommended && !refused && <Badge>Recommended</Badge>}
        </Typography>
      </legend>
      <Box className="choices" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, p: 0.5, borderRadius: 1, bgcolor: 'background.paper', justifySelf: 'start' }}>
        {BUTTONS[item.kind].map(([v, label, width]) => (
          <OptionCard key={v} name={item.id} width={width} selected={value === v} onMark={() => tick(t, item.id, v, text)}>{label}</OptionCard>
        ))}
      </Box>
      {suggestion && <Typography sx={secondary}>{`Why: ${suggestion.reason}`}</Typography>}
      {refused && (
        <Typography className="wide" sx={suggestion?.risk ? { fontSize: 14, fontWeight: 600 } : secondary}>
          {suggestion?.risk ? `Warning: ${suggestion.risk}` : suggestion ? 'Stays out of the prompt, in any wording.' : "Dropped. The prompt won't use this assumption or assume the opposite."}
        </Typography>
      )}
      {value === 'free' && <FreeText t={t} id={item.id} label={!suggestion ? 'Corrected version' : t.promptLanguage === languageOf(t.draft!) ? 'Text that will go into the prompt' : `Text that will go into the prompt, translated into ${PROMPT_LANGUAGES[t.promptLanguage]}`} />}
    </DoubleRow>
  );
}

function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box component="section" sx={{ containerType: 'inline-size', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 40 }}>
        <Typography variant="h3">{title}</Typography>
        {action}
      </Box>
      {children}
    </Box>
  );
}

function RemainingButton({ t, kind, label }: { t: AppUI; kind: 'assumption' | 'suggestion'; label: string }) {
  const ids = remaining(t.draft!, kind);
  return (
    <Button disabled={!ids.length} onClick={() => t.submitAnswers(Object.fromEntries(ids.map((id) => [id, { value: 'yes' }])))}>
      {label}{ids.length ? ` (${ids.length})` : ''}
    </Button>
  );
}

export function Confirmation({ t }: { t: AppUI }) {
  const r = t.draft!;
  const interpretation = r.interpretation!;
  const { done, total, missing, risks } = status(r);
  const extraOnly = extraPending(r);
  // Freezes the extra question on screen while it's being answered; otherwise it would vanish on the first click.
  const extraOpen = useRef(extraOnly);
  if (extraOnly) extraOpen.current = true;
  const showExtraOnly = extraOpen.current && !!r.extra;

  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  // The shortcut goes through the same rule as the button.
  const { generate } = t;
  useEffect(() => {
    const pressKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && e.ctrlKey && !e.isComposing && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        generate();
      }
    };
    window.addEventListener('keydown', pressKey);
    return () => window.removeEventListener('keydown', pressKey);
  }, [generate]);

  const items = itemsOf(r);
  const questions = questionsOf(r).map((p) => ({ question: p, item: items.find((i) => i.id === p.id)! })).filter(({ question }) => !showExtraOnly || question === r.extra);

  const count = (
    <Box
      sx={{
        position: 'sticky', bottom: 0, zIndex: 1, order: 3, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 1.75,
        background: 'linear-gradient(transparent, var(--mui-palette-background-default) 16px)',
        [WIDE]: { position: 'static', order: 0, display: 'grid', p: 2.5, borderRadius: 1.25, background: 'var(--mui-palette-background-paper)' },
      }}
    >
      <Box role="status" sx={{ flex: 1, minWidth: 220, [WIDE]: { minWidth: 0 } }}>
        <Typography sx={{ fontWeight: 600, color: 'text.secondary' }}>
          <Box component="span" sx={{ ...titleFont, lineHeight: 1, fontSize: 26, color: 'text.primary', [WIDE]: { fontSize: 54 } }}>{done}</Box> {`of ${total} answered`}
        </Typography>
        <Typography id="missing" sx={{ ...secondary, mt: 0.5 }}>
          {missing ?? (risks ? (risks > 1 ? `All answered. Warning: you left out ${risks} safety suggestions.` : 'All answered. Warning: you left out a safety suggestion.') : 'All answered. You can still change any answer.')}
        </Typography>
      </Box>
      <LinearProgress variant="determinate" value={total ? (done / total) * 100 : 100} aria-label="Answers given" sx={{ display: 'none', height: 8, borderRadius: 1, bgcolor: 'var(--highlight)', [WIDE]: { display: 'block' } }} />
      {r.versions.length > 0 && <Button variant="text" onClick={t.backToPrompt}>Back to the prompt</Button>}
      <MainButton disabled={!!missing} aria-describedby="missing" title={"Ctrl+Enter"} onClick={generate}>{r.versions.length ? 'Generate again' : 'Generate prompt'}</MainButton>
    </Box>
  );

  return (
    <Box component="section" aria-labelledby="confirmation-title" sx={{ display: 'flex', flexDirection: 'column', gap: 2, [WIDE]: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 290px', gap: 4, alignItems: 'start' } }}>
      <Box sx={{ order: 1, minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3 }}>
        <Box sx={{ display: 'grid', gap: 0.75 }}>
          <Typography variant="h2" id="confirmation-title" ref={title} tabIndex={-1} sx={{ outline: 'none', fontSize: 15, fontWeight: 600, color: 'text.secondary' }}>
            {showExtraOnly ? 'Your answers raised one more question' : 'Confirm before generating the prompt'}
          </Typography>
          <Typography component="p" sx={{ ...titleFont, fontWeight: 600, lineHeight: 1.35, fontSize: 24, textWrap: 'pretty', maxWidth: '62ch', overflowWrap: 'anywhere' }}>{showExtraOnly ? 'This is the last one. Your other answers are saved.' : `Here's what I understood: ${interpretation.understanding}`}</Typography>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3.5, alignItems: 'start' }}>
          {questions.length > 0 && (
            <Group title={showExtraOnly ? 'Question' : 'Questions'}>
              {questions.map(({ question, item }) => <QuestionRow key={item.id} t={t} item={item} question={question} />)}
            </Group>
          )}
          {!showExtraOnly && interpretation.assumptions.length > 0 && (
            <Group title="Assumptions" action={<RemainingButton t={t} kind="assumption" label="Confirm the rest" />}>
              {interpretation.assumptions.map((p, i) => <DecisionRow key={p.id} t={t} item={{ id: p.id, kind: 'assumption', n: i + 1 }} text={p.text} />)}
            </Group>
          )}
          {!showExtraOnly && interpretation.suggestions.length > 0 && (
            <Group title="Suggestions" action={<RemainingButton t={t} kind="suggestion" label="Include the rest" />}>
              {t.promptLanguage !== languageOf(r) && <Typography sx={secondary}>{`You decide in the language of your request. The approved text goes into the prompt translated into ${PROMPT_LANGUAGES[t.promptLanguage]}.`}</Typography>}
              {interpretation.suggestions.map((a, i) => <DecisionRow key={a.id} t={t} item={{ id: a.id, kind: 'suggestion', n: i + 1 }} text={a.prompt_text} suggestion={a} />)}
            </Group>
          )}
        </Box>
      </Box>
      {/* Narrow: the box goes away, the notices close the list and the count sticks to the footer. */}
      <Box sx={{ display: 'contents', [WIDE]: { order: 2, display: 'grid', gap: 3, position: 'sticky', top: 16 } }}>
        {count}
        {interpretation.notices.length > 0 && (
          <Box component="aside" aria-label="Notes" sx={{ order: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography variant="h3" component="h2" sx={{ mb: 1 }}>Good to know</Typography>
            {interpretation.notices.map((a) => <Typography key={a} sx={{ mb: 1 }}>{a}</Typography>)}
          </Box>
        )}
      </Box>
    </Box>
  );
}
