import type { Narrative } from '@regulars/contracts';
import { unknownNumbers } from './check.ts';
import { narrativeFacts, templateNarrative, type NarrativeInput } from './facts.ts';
import type { LlmClient } from './llm.ts';

const ATTEMPTS = 2;
const MAX_PARAGRAPHS = 4, MAX_LENGTH = 1600;

const RULES = `You write a short summary of a forecast for a food truck owner.
Use only the facts you are given. Write 2 to 4 short paragraphs of plain text, at an 8th grade reading level.
Copy every number exactly as the facts write it, with its sign and symbol, and keep each range with its
"most likely" value. Write no other number, in digits or in words. Do not work anything out, round or compare
amounts yourself. Do not suggest a schedule. Say "regulars", "range", "most likely" and "the model".
Never say "AI", "algorithm", "confidence interval" or "mean".`;

/** A model's summary when it passes the number check, otherwise the template. */
export async function writeNarrative(llm: LlmClient | null, input: NarrativeInput, names: string[]): Promise<Narrative> {
  const template: Narrative = { text: templateNarrative(input), source: 'template' };
  if (!llm) return template;
  const facts = narrativeFacts(input);
  let request = `Facts:\n${facts.map((f) => `- ${f}`).join('\n')}`;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let text: string;
    try {
      text = (await llm(RULES, request)).trim();
    } catch (error) {
      console.error('Summary model failed:', (error as Error).name);
      return template;
    }
    const unknown = unknownNumbers(text, facts, names);
    const shaped = text.length > 0 && text.length <= MAX_LENGTH && text.split(/\n\s*\n/).length <= MAX_PARAGRAPHS;
    if (shaped && !unknown.length) return { text, source: 'llm' };
    request += `\n\nYour last answer was not usable${unknown.length ? `: these numbers are not in the facts: ${unknown.join(', ')}` : ''}. Try again.`;
  }
  return template;
}
