import analysisMd from '../../resources/analysis.md?raw';
import interpretationMd from '../../resources/interpretation.md?raw';
import { languageOf, status } from '../shared/confirmation';
import { NO_PROJECT, type Analysis, type Deliverable, type Fact, type Generation, type PromptLanguage, type Interpretation, type RequestLanguage, type Draft, type AnalysisResult } from '../shared/types';
import { runClaude, type Execution, type Executable } from './claude';
import { runCodex } from './codex';
import type { Config } from './config';
import { loadContext, saveAnalysis } from './context';
import { Failure } from './errors';
import { takeSnapshot } from './snapshot';
import { broadFolderWarning } from './folder';
import { generationInput, interpretationInput, generationInstructions, buildPrompt, normalizeExtra, normalizeFacts, normalizeInterpretation, NO_PROJECT_READING } from './prompt';
import type { Drafts } from './drafts';
import { analysisSchema, generationSchema, finalGenerationSchema, requestedInterpretationSchema } from './schema';

const MAX_REQUEST = 100_000;

const runWith = (o: Execution) => (o.exe.home ? runCodex(o) : runClaude(o));

/** Enforces one process at a time and handles cancellation. */
export class PromptBuilder {
  private current: AbortController | null = null;

  constructor(
    private readonly locate: () => Executable,
    private readonly config: () => Config,
    private readonly drafts: Drafts,
    private readonly dictionary: string,
    private readonly promptLanguage: () => PromptLanguage,
  ) {}

  cancel(): void {
    this.current?.abort();
  }

  requireIdle(): void {
    if (this.current) throw new Failure('busy');
  }

  private async exclusive<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    this.requireIdle();
    const controller = new AbortController();
    this.current = controller;
    try {
      return await task(controller.signal);
    } finally {
      this.current = null;
    }
  }

  analyze(folder: string, confirmedBroad: boolean): Promise<AnalysisResult> {
    return this.exclusive(async (signal) => {
      const notice = broadFolderWarning(folder);
      if (notice && !confirmedBroad) throw new Failure('folder', `${notice} Confirm before analyzing it.`);
      // Before the analysis: whatever changes while it runs counts as a change.
      const snapshot = await takeSnapshot(folder).catch(() => null);
      const { analysisEffort, analysisMinutes } = this.config();
      const analysis = await runWith({
        exe: this.locate(),
        folder,
        instructions: analysisMd,
        input: 'Analyze the project in the current folder.',
        schema: analysisSchema,
        effort: analysisEffort,
        allowedTools: 'Read,Glob,Grep',
        minutes: analysisMinutes,
        signal,
      });
      return saveAnalysis(folder, analysis as Analysis, snapshot);
    });
  }

  /** Without a project, the AI sits in an empty folder without tools: there's nothing to read. */
  private callAi(o: Pick<Execution, 'instructions' | 'input' | 'schema' | 'allowedTools' | 'signal'> & { folder: string }): Promise<unknown> {
    const { promptEffort, promptMinutes } = this.config();
    return runWith({ ...o, ...(o.folder === NO_PROJECT && { folder: null, allowedTools: '' }), instructions: `${o.instructions}\n${this.dictionary}`, exe: this.locate(), effort: promptEffort, minutes: promptMinutes });
  }

  /** First call: finds what still needs deciding. Doesn't write the prompt. */
  interpret(folder: string): Promise<Draft> {
    return this.exclusive(async (signal) => {
      const { request, choice = [], interpretation } = this.drafts.read(folder);
      if (interpretation) throw new Failure('other', 'This request has already been read. Use "Edit my prompt" to start over.');
      if (!request.trim()) throw new Failure('other', 'Write your request before refining it.');
      if (request.length > MAX_REQUEST) throw new Failure('other', 'Your request is over 100,000 characters. Shorten it before refining.');
      const { request_language, deliverable_types, facts, ...answer } = (await this.callAi({
        folder,
        instructions: folder === NO_PROJECT ? interpretationMd + NO_PROJECT_READING : interpretationMd,
        input: interpretationInput(this.context(folder), request, choice),
        schema: requestedInterpretationSchema,
        allowedTools: 'Read,Glob,Grep',
        signal,
      })) as Interpretation & { request_language: RequestLanguage; deliverable_types: Deliverable[]; facts: Omit<Fact, 'id'>[] };
      const deliverables = choice.length ? choice : [...new Set(deliverable_types)];
      return this.drafts.write(folder, { language: request_language, interpretation: normalizeInterpretation(folder, answer), deliverables, facts: normalizeFacts(folder, facts, deliverables), extra: null, answers: {}, versions: [] });
    });
  }

  /** Second call: only runs with everything answered, even if the screen asks earlier. */
  generate(folder: string): Promise<Draft> {
    return this.exclusive(async (signal) => {
      const r = this.drafts.read(folder);
      if (!r.interpretation) throw new Failure('unanswered', 'Refine your request before generating the prompt.');
      const { missing } = status(r);
      if (missing) throw new Failure('unanswered', missing);
      const promptLanguage = this.promptLanguage();
      const answer = (await this.callAi({
        folder,
        instructions: generationInstructions(promptLanguage, languageOf(r), r.deliverables, !!r.choice?.length, folder === NO_PROJECT),
        input: generationInput(this.context(folder), r),
        schema: r.extra ? finalGenerationSchema : generationSchema,
        // Without Glob and Grep: generation doesn't search the project for files.
        allowedTools: 'Read',
        signal,
      })) as Generation;
      if (answer.new_question) {
        if (answer.parts.length) throw new Failure('invalid_answer');
        return this.drafts.write(folder, { extra: normalizeExtra(answer.new_question) });
      }
      const prompt = buildPrompt(r, answer.parts, promptLanguage, folder === NO_PROJECT);
      const { destination, title, terms_used, suggested_effort, images } = answer;
      const version = { createdAt: new Date().toISOString(), promptLanguage, destination, title, prompt, text: prompt, terms_used, suggested_effort, images, answers: r.answers };
      return this.drafts.write(folder, { versions: [...this.drafts.read(folder).versions, version] });
    });
  }

  private context(folder: string): string {
    if (folder === NO_PROJECT) return '';
    const context = loadContext(folder);
    if (!context) throw new Failure('context', "The context for this project wasn't found. Analyze the project again.");
    return context.markdown;
  }
}
