import type { Band } from '../aifit/engine/types';
import type { Option } from '../poker/domain/types';

/**
 * IA-FR-13: the AI-Fit suggestion shown next to the team result, after reveal only.
 * Band agent → Agent, hybrid → Hybrid, human → Human.
 */
export function suggestionFromReadiness(r: { band: Band; bandCapped: boolean } | null): {
  option: Option;
  text: string;
} | null {
  if (!r) return null;
  const option: Option = r.band === 'agent' ? 'agent' : r.band === 'hybrid' ? 'hybrid' : 'human';
  const label = option === 'agent' ? 'Agent' : option === 'hybrid' ? 'Hybrid' : 'Human';
  return {
    option,
    text: r.bandCapped ? `AI-Fit suggests: ${label} (capped by risk)` : `AI-Fit suggests: ${label}`,
  };
}
