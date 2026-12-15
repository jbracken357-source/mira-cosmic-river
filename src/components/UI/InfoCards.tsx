import { useCallback, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useBinaryStar, useMobile } from '../../hooks';
import { TRANSLATIONS } from '../../constants/translations';
import { EASE, INFO_CARD } from '../../constants/animation';
import { MIRA_PERIOD_DAYS, MIRA_RISE_DAYS, phaseReadout } from '../../lib/starClock';

const SPARKLINE_WIDTH = 160;
const SPARKLINE_HEIGHT = 30;
const DECLINE_FRACTION = 1 - MIRA_RISE_DAYS / MIRA_PERIOD_DAYS;

function curveBrightnessAt(phase: number): number {
  if (phase > DECLINE_FRACTION) {
    return 0.5 * (1 - Math.cos(Math.PI * ((phase - DECLINE_FRACTION) / (1 - DECLINE_FRACTION))));
  }
  return 0.5 * (1 + Math.cos(Math.PI * (phase / DECLINE_FRACTION)));
}

function buildLightCurvePath(): string {
  const steps = 48;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const ph = i / steps;
    const x = 4 + ph * (SPARKLINE_WIDTH - 8);
    const y = SPARKLINE_HEIGHT - 5 - curveBrightnessAt(ph) * (SPARKLINE_HEIGHT - 10);
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d;
}

const LIGHT_CURVE_PATH = buildLightCurvePath();

export type StarName = 'miraA' | 'miraB' | 'tail';

interface InfoCardsProps {
  selectedStar: StarName | null;
  onSelectStar: (star: StarName | null) => void;
}

export default function InfoCards({ selectedStar, onSelectStar }: InfoCardsProps) {
  const language = useBinaryStar((state) => state.language);
  const sky = useBinaryStar((state) => state.sky);
  const t = TRANSLATIONS[language];
  const isMobile = useMobile();
  const reduceMotion = Boolean(useReducedMotion());
  // #20: enter 180–240ms / exit 120–180ms; reduced motion fades instantly and
  // never displaces (no y offset at all).
  const enterDur = reduceMotion ? 0 : INFO_CARD.ENTER;
  const exitDur = reduceMotion ? 0 : INFO_CARD.EXIT;
  const riseEnter = reduceMotion ? 0 : isMobile ? 24 : 8;
  const riseExit = reduceMotion ? 0 : isMobile ? 16 : 6;
  const readout = phaseReadout(sky);
  const daysToMax = Math.round(readout.daysToNextMaximum);
  const daysToMin = Math.round(readout.daysToNextMinimum);
  const phaseLine =
    readout.milestone === 'maximum' || daysToMax === 0
      ? t.phaseAtMaximum
      : readout.milestone === 'minimum' || daysToMin === 0
        ? t.phaseAtMinimum
        : readout.direction === 'brightening'
          ? t.phaseDaysToMax.replace('{n}', String(daysToMax))
          : t.phaseDaysToMin.replace('{n}', String(daysToMin));

  // Focus bookkeeping (#20): the card is non-modal (no focus lock), but opening it
  // moves focus onto the card so Esc and Tab start from a sensible place, and
  // closing returns focus to whatever opened it (canvas click → body, which is a
  // no-op; keyboard trigger → the trigger button). The focus happens in the ref
  // callback, not an effect: with AnimatePresence mode="wait", switching directly
  // from one card to another mounts the new card only after the old one exits, and
  // an effect would fire while the ref still points at the leaving node.
  const returnFocusRef = useRef<Element | null>(null);
  const hadCardRef = useRef(false);
  const prevStarRef = useRef<StarName | null>(null);

  const handleCardRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    // The return target is captured on the FIRST open only; a card-to-card switch
    // keeps the original entry so closing still lands back where reading started.
    if (!hadCardRef.current) returnFocusRef.current = document.activeElement;
    hadCardRef.current = true;
    node.focus();
  }, []);

  useEffect(() => {
    if (!selectedStar && prevStarRef.current) {
      const el = returnFocusRef.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
      returnFocusRef.current = null;
      hadCardRef.current = false;
    }
    prevStarRef.current = selectedStar;
  }, [selectedStar]);

  // Esc closes from anywhere while a card is open; the listener only exists then.
  useEffect(() => {
    if (!selectedStar) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSelectStar(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedStar, onSelectStar]);

  const sparkPoint = useMemo(() => {
    const x = 4 + sky.pulsationPhase * (SPARKLINE_WIDTH - 8);
    const y = SPARKLINE_HEIGHT - 5 - sky.brightness * (SPARKLINE_HEIGHT - 10);
    return { x, y };
  }, [sky.pulsationPhase, sky.brightness]);

  // The first line says the relationship; the science paragraph follows whole (#89).
  // The tail's first line is the road sentence (#91): 「走过的路，留成一条光河。」
  const cardData: Record<
    StarName,
    { title: string; firstLine: string | null; desc: string; glow: string; hairline: string; border: string }
  > = {
    miraA: {
      title: t.miraA,
      firstLine: t.miraAFirstLine,
      desc: t.miraADesc,
      glow: 'from-orange-500/12',
      hairline: 'via-amber-400/75',
      border: 'border-amber-300/20',
    },
    miraB: {
      title: t.miraB,
      firstLine: t.miraBFirstLine,
      desc: t.miraBDesc,
      glow: 'from-sky-400/12',
      hairline: 'via-sky-300/80',
      border: 'border-sky-300/22',
    },
    tail: {
      title: t.tailLabel,
      firstLine: t.tailFirstLine,
      desc: t.tailDesc,
      glow: 'from-violet-500/14',
      hairline: 'via-violet-300/75',
      border: 'border-violet-300/22',
    },
  };

  const card = selectedStar ? (
    <motion.div
      key={selectedStar}
      ref={handleCardRef}
      tabIndex={-1}
      role="region"
      aria-label={cardData[selectedStar].title}
      data-testid="info-card"
      initial={{ opacity: 0, y: riseEnter }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: riseExit, transition: { duration: exitDur, ease: EASE.OUT } }}
      transition={{ duration: enterDur, ease: EASE.OUT }}
      className={
        // 程序焦点 (#113): opening the card focuses this container, and the
        // browser default outline would double the card's own border — the
        // border already says where it is. The close button inside keeps the
        // shared focus ring (buttons are interactive, the card is a reading
        // surface).
        (isMobile
          ? 'relative z-20 pointer-events-auto w-full'
          : 'absolute top-24 left-4 md:left-14 z-20 pointer-events-auto max-w-xs md:max-w-sm') +
        ' focus:outline-none'
      }
    >
      <div
        className={`relative overflow-hidden bg-[#06040d]/82 bg-gradient-to-br ${cardData[selectedStar].glow} to-transparent backdrop-blur-xl border ${cardData[selectedStar].border} shadow-[0_22px_60px_rgba(0,0,0,0.68)] ${
          isMobile
            ? 'rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]'
            : 'rounded-xl p-4 md:p-5'
        }`}
      >
        {/* 1px luminous hairline keyed to the selected star's colour temperature */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${cardData[selectedStar].hairline} to-transparent`}
        />
        <button
          data-testid="info-card-close"
          aria-label={t.tonightClose}
          onClick={() => onSelectStar(null)}
          className="absolute top-1 right-1 min-h-11 min-w-11 inline-flex items-center justify-center text-white/55 hover:text-white/90 transition-colors text-xl leading-none"
        >
          ×
        </button>

        <h3 className="font-display text-xl md:text-2xl text-white/92 mb-2 tracking-wide">
          {cardData[selectedStar].title}
        </h3>

        {cardData[selectedStar].firstLine && (
          <p
            data-testid="info-card-first-line"
            className="text-xs md:text-sm text-white/82 font-extralight leading-relaxed mb-2 text-pretty"
          >
            {cardData[selectedStar].firstLine}
          </p>
        )}

        <p
          data-testid="info-card-science"
          className="text-xs md:text-sm text-white/68 font-extralight leading-relaxed mb-4 text-pretty"
        >
          {cardData[selectedStar].desc}
        </p>

        {selectedStar === 'miraA' && (
          <div className="mb-1 pt-2.5 border-t border-white/10">
            {/* Tonight's live position on Mira A's 332-day pulsation light curve */}
            <svg
              aria-hidden="true"
              data-testid="mira-light-curve"
              width={SPARKLINE_WIDTH}
              height={SPARKLINE_HEIGHT}
              viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
              className="mb-2 block overflow-visible"
            >
              <path
                d={LIGHT_CURVE_PATH}
                fill="none"
                stroke="rgba(255, 214, 160, 0.36)"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              <circle
                cx={sparkPoint.x}
                cy={sparkPoint.y}
                r="6.5"
                fill="rgba(255, 198, 120, 0.24)"
              />
              <circle
                cx={sparkPoint.x}
                cy={sparkPoint.y}
                r="2.8"
                fill="#ffd38e"
              />
            </svg>
            <p
              data-phase-days-to-max={daysToMax}
              data-phase-days-to-min={daysToMin}
              data-phase-direction={readout.direction}
              data-phase-milestone={readout.milestone}
              className="text-xs md:text-sm text-white/78 font-extralight leading-relaxed"
            >
              {phaseLine}
            </p>
            {readout.milestone === 'none' && (
              // 相位方向 rides the phase line at the 文字底线 (#113): 12px and
              // /55 — the direction reads as copy, not as decoration.
              <p className="text-xs tracking-[0.15em] uppercase text-white/55 font-extralight mt-1">
                {readout.direction === 'brightening' ? t.phaseBrightening : t.phaseFading}
              </p>
            )}
          </div>
        )}
      </div>
    </motion.div>
  ) : null;

  if (isMobile) {
    return (
      <div className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-stretch pointer-events-none">
        <AnimatePresence mode="wait">{card}</AnimatePresence>
      </div>
    );
  }

  return <AnimatePresence mode="wait">{card}</AnimatePresence>;
}
