import { AA_NON_TEXT, AA_TEXT, contrastRatio, NEAR_BLACK, WHITE } from '@/lib/colour/contrast';
import { suggestAccessibleColour } from '@/lib/colour/suggest';

export interface ContrastIssue {
  field: 'primary' | 'secondary' | 'accent';
  message: string;
  /** The nearest same-hue colour that passes, or null when none does. */
  suggestion: string | null;
}

const tryInstead = (s: string | null) =>
  s ? ` Try ${s} instead.` : ' Choose a darker or lighter colour.';

/**
 * The spec §6.2 rules, in plain words (P5-E). Client-safe: the colour fields check as the admin types,
 * and the publish action refuses the same things.
 *   primary   ≥ 4.5:1 on white (it is used for links and headings)
 *   secondary ≥ 4.5:1 with its automatic text colour (white or near-black, whichever reads better)
 *   accent    ≥ 3:1 on white (borders, icons and highlights, never body text)
 */
export function contrastIssues(theme: {
  primary: string;
  secondary: string;
  accent?: string | undefined;
}): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  if (contrastRatio(theme.primary, WHITE) < AA_TEXT) {
    const suggestion = suggestAccessibleColour(theme.primary, WHITE, AA_TEXT);
    issues.push({
      field: 'primary',
      suggestion,
      message: `Text in this colour is hard to read on a white background.${tryInstead(suggestion)}`,
    });
  }
  const ink = Math.max(
    contrastRatio(theme.secondary, WHITE),
    contrastRatio(theme.secondary, NEAR_BLACK),
  );
  if (ink < AA_TEXT) {
    const suggestion = suggestAccessibleColour(theme.secondary, WHITE, AA_TEXT);
    issues.push({
      field: 'secondary',
      suggestion,
      message: `Neither white nor black text is easy to read on this colour.${tryInstead(suggestion)}`,
    });
  }
  if (theme.accent && contrastRatio(theme.accent, WHITE) < AA_NON_TEXT) {
    const suggestion = suggestAccessibleColour(theme.accent, WHITE, AA_NON_TEXT);
    issues.push({
      field: 'accent',
      suggestion,
      message: `This colour is too pale to see on a white background.${tryInstead(suggestion)}`,
    });
  }
  return issues;
}
