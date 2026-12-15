import { useBinaryStar, useAmbientSound } from '../../hooks';
import { TRANSLATIONS } from '../../constants/translations';
import { ambientLabel } from '../../lib/ambientPreference';

// 环境音 toggle (#22): a quiet header button, present in the explore header and
// during the full cinematic. The label is the honest state — off, playing
// (pressed), waiting for a gesture (点按开启), or failed with retry — never a
// playing claim that is not real. `compact` (#111) is the phone-portrait bar's
// one-row voice: compact-label, the row's shared language-split size (#113 —
// zh 12px, en keeps the 10px the 320px margin was tuned to), and in English a
// few words for each state (#151).
export default function AmbientToggle({ compact = false }: { compact?: boolean }) {
  const language = useBinaryStar((state) => state.language);
  const phase = useAmbientSound((state) => state.phase);
  const toggle = useAmbientSound((state) => state.toggle);

  const label = ambientLabel(phase, TRANSLATIONS[language], compact);

  return (
    <button
      data-testid="ambient-toggle"
      data-ambient-toggle
      data-ambient-phase={phase}
      aria-pressed={phase !== 'off' && phase !== 'failed'}
      onClick={toggle}
      className={`pointer-events-auto min-h-11 min-w-11 inline-flex items-center justify-center gap-2 font-extralight transition-colors ${
        compact ? 'compact-label' : 'text-xs tracking-widest'
      } ${
        phase === 'playing' ? 'text-white/70 hover:text-white/90' : 'whisper-btn'
      }`}
    >
      {/* Fixed 7px indicator slot so geometry never reflows across phases or wraps compact bars. */}
      <span
        aria-hidden="true"
        className="w-[7px] h-[11px] shrink-0 inline-flex items-end justify-between"
      >
        {phase === 'playing' ? (
          <>
            <span className="mira-wave-bar w-px h-full rounded-full bg-[#f2d8a8]" />
            <span className="mira-wave-bar w-px h-full rounded-full bg-[#f2d8a8]" />
            <span className="mira-wave-bar w-px h-full rounded-full bg-[#f2d8a8]" />
          </>
        ) : (
          <span
            className={`m-auto w-1.5 h-1.5 rounded-full transition-colors ${
              phase === 'failed'
                ? 'bg-red-400/70'
                : phase === 'enabling' || phase === 'pending-gesture'
                  ? 'bg-white/50 animate-pulse'
                  : 'border border-white/30'
            }`}
          />
        )}
      </span>
      {label}
    </button>
  );
}
