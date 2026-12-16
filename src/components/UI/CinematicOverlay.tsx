import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useBinaryStar, useMobile, usePortrait, useEntryReadiness, useTonightSave } from '../../hooks';
import { TRANSLATIONS } from '../../constants/translations';
import { TRANSITIONS } from '../../constants/animation';
import { openingSegment } from '../../lib/openingTimeline';
import { topBarBacking, topBarVisibility } from '../../lib/topBarVisibility';
import { rememberFlag, rememberedFlag } from '../../lib/rememberedFlag';
import type { StarName } from './InfoCards';
import AmbientToggle from './AmbientToggle';
import LowerEdge from './LowerEdge';
import TonightSave from './TonightSave';

// 误触保护 (#109): 「我自己看」 and 完整开场 trade places at the same corner
// spot the moment the viewer leaves the full opening, so on a touch screen the
// second press of a double-tap (or a laggy first press) lands on 完整开场 and
// restarts the ritual the viewer just declined. For ~500ms after the leave
// (spec #107) the replay button holds that echo — a deliberate press never meets
// the window. The stamp lives here rather than in the store because only this
// exit path is a mistap source: direct entry and the natural ending arrive
// without a finger already down.
const REPLAY_MISTAP_GUARD_MS = 500;
let leftOpeningAt = 0;
let replayGuardArmed = false;

// Cinematic overlay: 15-second opening text sequence
export default function CinematicOverlay({
  onSelectStar,
}: {
  onSelectStar: (star: StarName | null) => void;
}) {
  const language = useBinaryStar((state) => state.language);
  const cinematicTime = useBinaryStar((state) => state.cinematicTime);
  const introComplete = useBinaryStar((state) => state.introComplete);
  const setLanguage = useBinaryStar((state) => state.setLanguage);
  const t = TRANSLATIONS[language];
  const reduceMotion = Boolean(useReducedMotion());
  const fade = reduceMotion ? 0 : TRANSITIONS.FADE_IN;
  const finalFade = reduceMotion ? 0 : TRANSITIONS.FINAL_TEXT_FADE;
  // cinematicTime is the quantized mark, not the raw clock. openingSegment of a
  // mark is identical to openingSegment of any t in that beat — including title,
  // which is true because the mark has landed on FINAL_TEXT, not because the
  // overlay re-compares the constant.
  const segment = openingSegment(cinematicTime);
  const caption = segment.caption ? t[segment.caption] : null;

  const handleLookMyself = () => {
    leftOpeningAt = Date.now();
    replayGuardArmed = true;
    useBinaryStar.getState().setIntroComplete(true);
  };

  // While the entry gate is still waiting on materials (#24), the opening has
  // not started: the loading still alone holds the screen.
  const entryGate = useEntryReadiness((state) => state.gate);

  if (introComplete) {
    return <ExploreUI onSelectStar={onSelectStar} />;
  }

  if (entryGate === 'waiting') {
    return null;
  }

  return (
    <div
      data-testid="cinematic-overlay"
      className="relative z-10 flex h-dvh w-full pointer-events-none select-none overflow-hidden"
    >
      {/* Top-right control cluster during the opening: 环境音 and 语言 stay through
          the whole sequence, and 「我自己看」 (#90) leaves it early. The leave button
          wears a quiet pill so it never reads as a sibling of the bare language
          switch beside it. */}
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] pointer-events-auto z-50 flex items-center gap-5 md:gap-7">
        <AmbientToggle />
        <button
          data-testid="look-myself"
          onClick={handleLookMyself}
          className="whisper-btn min-h-11 px-4 inline-flex items-center justify-center text-xs font-extralight tracking-widest border border-white/15 rounded-full hover:border-white/35"
        >
          {t.lookMyself}
        </button>
        <button
          data-testid="language-toggle"
          onClick={() => setLanguage(language === 'en' ? 'ch' : 'en')}
          className="whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center text-xs font-extralight tracking-widest"
        >
          {language === 'en' ? '中文' : 'EN'}
        </button>
      </div>

      {/* One caption at a time; exit finishes before the next line enters. */}
      <AnimatePresence mode="wait">
        {caption && (
          <motion.div
            key={caption}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, filter: 'blur(8px)', letterSpacing: '0.18em' }
            }
            animate={
              reduceMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, filter: 'blur(0px)', letterSpacing: '0.12em' }
            }
            exit={
              reduceMotion
                ? { opacity: 0, transition: { duration: 0 } }
                : {
                    opacity: 0,
                    y: -5,
                    filter: 'blur(4px)',
                    transition: { duration: TRANSITIONS.CAPTION_EXIT, ease: [0.4, 0, 1, 1] },
                  }
            }
            transition={{
              duration: reduceMotion ? 0 : Math.min(fade, 0.72),
              ease: [0.16, 1, 0.3, 1],
            }}
            className="absolute bottom-32 md:bottom-24 left-6 md:left-12 right-6 md:right-12 pointer-events-none select-none"
          >
            <p
              className="text-white/88 text-lg md:text-2xl font-extralight leading-relaxed"
              style={{
                textShadow:
                  '0 2px 18px rgba(0, 0, 0, 0.92), 0 0 28px rgba(254, 243, 199, 0.24), 0 0 56px rgba(255, 179, 107, 0.12)',
              }}
            >
              {caption}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Final text (12.5-15s) — visibility is the segment's title field. */}
      <AnimatePresence>
        {segment.title && (
          <motion.div
            key="text-final"
            data-testid="final-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduceMotion ? 0 : Math.min(finalFade, 1.0), ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-1/3 left-6 md:left-12 pointer-events-none select-none"
            style={{
              textShadow:
                '0 2px 20px rgba(0, 0, 0, 0.92), 0 0 36px rgba(254, 243, 199, 0.22)',
            }}
          >
            <motion.h1
              initial={
                reduceMotion
                  ? false
                  : { filter: 'blur(6px)', letterSpacing: '0.06em', y: 6 }
              }
              animate={
                reduceMotion
                  ? { filter: 'blur(0px)', letterSpacing: '0.14em', y: 0 }
                  : { filter: 'blur(0px)', letterSpacing: '0.16em', y: 0 }
              }
              transition={{ duration: reduceMotion ? 0 : 1.05, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-5xl md:text-7xl lg:text-8xl font-light text-white/92"
            >
              Mira
            </motion.h1>
            <motion.div
              aria-hidden="true"
              initial={reduceMotion ? false : { scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{
                duration: reduceMotion ? 0 : 0.85,
                delay: reduceMotion ? 0 : 0.2,
                ease: [0.16, 1, 0.3, 1],
              }}
              style={{ transformOrigin: 'center' }}
              className="h-px w-28 md:w-44 my-3.5 bg-gradient-to-r from-transparent via-[#f6d699]/80 to-transparent shadow-[0_0_12px_rgba(246,214,153,0.45)]"
            />
            {/* Italic belongs to the Latin run only — synthetic oblique on CJK
                glyph shapes reads as broken, not romantic. */}
            <motion.p
              data-testid="opening-subtitle"
              initial={reduceMotion ? false : { opacity: 0, y: 6, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{
                duration: reduceMotion ? 0 : 0.72,
                delay: reduceMotion ? 0 : 0.28,
                ease: [0.16, 1, 0.3, 1],
              }}
              className={`text-white/75 text-sm md:text-lg font-extralight tracking-[0.24em] ${language === 'en' ? 'italic' : ''}`}
            >
              {t.subtitle}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Once the viewer has manipulated the scene, the interaction hint has done its
// job — remembered across visits like the seen-opening flag.
const LEARNED_CONTROLS_KEY = 'mira:learned-controls';

function hasLearnedControls(): boolean {
  return rememberedFlag(LEARNED_CONTROLS_KEY);
}

function persistLearnedControls(): void {
  rememberFlag(LEARNED_CONTROLS_KEY);
}

// Minimal explore-mode UI
function ExploreUI({ onSelectStar }: { onSelectStar: (star: StarName | null) => void }) {
  useLayoutEffect(() => {
    if (!replayGuardArmed) return;
    replayGuardArmed = false;
    leftOpeningAt = Date.now();
  }, []);
  const language = useBinaryStar((state) => state.language);
  const setLanguage = useBinaryStar((state) => state.setLanguage);
  const isPlaying = useBinaryStar((state) => state.isPlaying);
  const cardOpen = useBinaryStar((state) => state.cardOpen);
  const epilogueVisible = useBinaryStar((state) => state.epilogueVisible);
  const manipulated = useBinaryStar((state) => state.exploreManipulated);
  const awayFromMainView = useBinaryStar((state) => state.awayFromMainView);
  const tonightOpen = useTonightSave((state) => state.phase !== 'idle');
  const t = TRANSLATIONS[language];
  const isMobile = useMobile();
  const portrait = usePortrait();
  const reduceMotion = Boolean(useReducedMotion());

  // The epilogue is the emotional close: the whole interface lets go of the screen,
  // first intentional input (which ends the epilogue) brings it back.
  const epilogueHush = epilogueVisible;
  // While a panel owns the viewer's attention the ambient hints step aside — the
  // mobile bottom sheet would sit on top of them anyway.
  const hintsQuiet = tonightOpen || (isMobile && cardOpen);

  // 顶栏 (#90): the quiet first look holds 环境音, 语言 and 完整开场 only; the
  // visit's first drag or zoom graduates 暂停 and 今晚的 Mira, and 主视角 exists
  // only while the camera is off the main view. On the phone-portrait bar (#111)
  // the row never wraps: 暂停 (once it exists), 完整开场 and 语言 tuck into 「更多」.
  const bar = topBarVisibility({ manipulated, awayFromMainView, compact: isMobile });
  const tucked = bar.tucked;
  const backing = topBarBacking({ compact: isMobile, portrait, awayFromMainView });

  // The wordmark gives way only where the row would otherwise wrap (#149). On a
  // 320-wide phone in English the fullest row and the wordmark are wider than the
  // bar. The row decides by measurement, so a new label or another frame needs
  // no number here.
  const headerRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const wordmarkRef = useRef<HTMLSpanElement>(null);
  const [wordmarkYields, setWordmarkYields] = useState(false);
  const rowControls = 1 + Number(bar.returnToView) + Number(bar.tonightSave);
  // `tucked` is a fresh object on every render; the fit keys on the fact, not the object.
  const compact = tucked !== null;
  useLayoutEffect(() => {
    const header = headerRef.current;
    const controls = controlsRef.current;
    const wordmark = wordmarkRef.current;
    if (!header || !controls || !wordmark) return;
    // Only what sits in the row counts. 「今晚的 Mira」 opens its panel from inside
    // this element, and a panel out of the flow takes no room in the row.
    const row = [...controls.children].filter(
      (child) => !/^(absolute|fixed)$/.test(getComputedStyle(child).position),
    );
    const fit = () => {
      const style = getComputedStyle(header);
      const room = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const gap = parseFloat(getComputedStyle(controls).columnGap) || 0;
      const widths = row.reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
      // The gaps between the controls.
      const gaps = gap * (row.length - 1);
      setWordmarkYields(widths + gaps + wordmark.offsetWidth > room);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(header);
    for (const child of row) observer.observe(child);
    return () => observer.disconnect();
  }, [compact, rowControls, language]);

  // 「更多」 (#111): the panel below the bar. It opens on the button, closes on an
  // outside press or Esc, and hands focus back to the button on the way out (#114's
  // pattern — the panel never traps the keyboard). A language switch inside only
  // swaps the labels; the panel itself stays open and keeps its focus.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (panelRef.current?.contains(target) || moreRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const moreButton = moreRef.current;
    panelRef.current?.focus();
    return () => moreButton?.focus();
  }, [moreOpen]);

  // The compact row's voice (#111, at the 文字底线 #113): the phone row holds
  // 主视角, 今晚的 Mira, 环境音 and 「更多」 side by side. compact-label carries
  // the language split — zh 12px, en keeps #111's 10px — with the measured
  // margins living in index.css beside the rule.
  const rowText = tucked ? 'compact-label' : 'text-xs tracking-widest';

  // The interaction hint leaves once the viewer has actually manipulated the scene
  // (drag/zoom land on the canvas; presses on UI buttons do not count). 学会 is
  // remembered across visits like the seen-opening flag — and once learned, no
  // 「?」 recall ever takes the hint's place (#90). The same first manipulation
  // graduates the quiet top bar for this visit. Once the flag is on, gestures
  // never write storage again — the read-back guard keeps them to a cheap lookup.
  const [hintDismissed, setHintDismissed] = useState(() => hasLearnedControls());
  useEffect(() => {
    const note = (event: Event) => {
      if (!(event.target instanceof HTMLCanvasElement)) return;
      if (!hasLearnedControls()) persistLearnedControls();
      setHintDismissed(true);
      useBinaryStar.getState().noteExploreManipulation();
    };
    window.addEventListener('pointerdown', note, { passive: true });
    window.addEventListener('wheel', note, { passive: true });
    window.addEventListener('touchstart', note, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', note);
      window.removeEventListener('wheel', note);
      window.removeEventListener('touchstart', note);
    };
  }, []);

  return (
    <div
      data-testid="explore-ui"
      className="relative z-10 flex h-dvh w-full pointer-events-none select-none overflow-hidden"
    >
      {/* 顶栏: the exit is the epilogue's own budget (#90, TRANSITIONS.
          TOP_BAR_EPILOGUE_EXIT, 0.3–0.5s); the slower return (TRANSITIONS.
          TOP_BAR_EPILOGUE_RETURN) comes after the interrupt. CSS takes the
          duration from the destination state, so one property carries both. */}
      <header
        ref={headerRef}
        data-testid="top-bar"
        style={{
          transitionDuration: epilogueHush
            ? `${TRANSITIONS.TOP_BAR_EPILOGUE_EXIT * 1000}ms`
            : `${TRANSITIONS.TOP_BAR_EPILOGUE_RETURN * 1000}ms`,
        }}
        className={`absolute top-0 left-0 right-0 ${tucked ? 'px-3' : 'px-4 md:px-14'} pt-[max(1rem,env(safe-area-inset-top))] pb-4 md:pb-8 flex items-center justify-between transition-opacity ${
          epilogueHush ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* 顶栏衬底 (#137): the 竖屏长卷 pins the pair into the upper right, so a zoom
            brings the red giant's disc under the compact bar and the row's 55% words
            drop to about 2:1. A gradient in the page's own void black backs the row
            while 「主视角」 exists, in the tall frame only (topBarBacking). It mounts
            with the control and fades out after it, because the idle creep can
            summon the control while the viewer only watches (#148). */}
        <AnimatePresence>
          {backing && (
            <motion.div
              data-testid="top-bar-backing"
              aria-hidden="true"
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : TRANSITIONS.TOP_BAR_BACKING_FADE } }}
              transition={{ duration: reduceMotion ? 0 : TRANSITIONS.TOP_BAR_BACKING_FADE }}
              className="pointer-events-none absolute inset-x-0 top-0 h-[160%] -z-10 bg-gradient-to-b from-void-black/85 via-void-black/70 to-transparent"
            />
          )}
        </AnimatePresence>
        <div className="flex items-center gap-3 md:gap-6">
          {/* Out of the row and unseen while it gives way; it keeps its width, so
              the measurement can bring it back. */}
          <motion.span
            ref={wordmarkRef}
            data-testid="top-bar-wordmark"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduceMotion ? 0 : TRANSITIONS.EXPLORE_TRANSITION }}
            className={`font-display ${tucked ? 'text-xl' : 'text-2xl md:text-3xl'} text-white/90 font-light tracking-widest ${wordmarkYields ? 'absolute invisible' : ''}`}
          >
            Mira
          </motion.span>
        </div>

        <div ref={controlsRef} className={`ml-auto flex items-center justify-end flex-wrap ${tucked ? 'gap-2' : 'gap-3 md:gap-7'}`}>
          {bar.returnToView && (
            <button
              data-testid="return-to-view"
              onClick={() => useBinaryStar.getState().requestReturnToExplore()}
              className={`pointer-events-auto whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center font-extralight ${rowText}`}
            >
              {t.returnToView}
            </button>
          )}
          {bar.tonightSave && <TonightSave compact={compact} />}
          <AmbientToggle compact={compact} />
          {bar.pause && !tucked && (
            <button
              data-testid="pause-toggle"
              aria-pressed={!isPlaying}
              aria-label={isPlaying ? t.pause : t.resume}
              onClick={() => useBinaryStar.getState().setPlaying(!isPlaying)}
              className={`pointer-events-auto whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center font-extralight ${rowText}`}
            >
              {isPlaying ? t.pause : t.resume}
            </button>
          )}
          {!tucked && (
            <button
              data-testid="replay-opening"
              aria-label={t.replayOpening}
              onClick={() => {
                // The echo guard (#109): inside the window the press is the mistap's
                // second landing, not a wish to watch the opening again.
                if (Date.now() - leftOpeningAt < REPLAY_MISTAP_GUARD_MS) return;
                useBinaryStar.getState().setIntroComplete(false);
              }}
              className={`pointer-events-auto whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center font-extralight ${rowText}`}
            >
              {t.replayOpening}
            </button>
          )}
          {!tucked && (
            <button
              data-testid="language-toggle"
              onClick={() => setLanguage(language === 'en' ? 'ch' : 'en')}
              className={`pointer-events-auto whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center font-extralight ${rowText}`}
            >
              {language === 'en' ? '中文' : 'EN'}
            </button>
          )}
          {tucked && (
            <button
              ref={moreRef}
              data-testid="more-toggle"
              aria-expanded={moreOpen}
              aria-haspopup="true"
              onClick={() => setMoreOpen((open) => !open)}
              className={`pointer-events-auto whisper-btn min-h-11 min-w-11 inline-flex items-center justify-center font-extralight ${rowText}`}
            >
              {t.moreMenu}
            </button>
          )}
        </div>

        {/* 「更多」 (#111): the compact row's second shelf. It anchors to the bar's
            left, below the wordmark — the 竖屏长卷 pins the pair into the upper
            right, so a right-dropped panel would sit on the 双星; the left drop
            clears both discs at every phone frame. The fade is opacity only, and
            during the epilogue's hush the panel lets go of the screen with the
            whole bar (no pointer events, invisible with the header). */}
        <AnimatePresence>
          {tucked && moreOpen && (
            <motion.div
              ref={panelRef}
              data-testid="more-panel"
              role="group"
              aria-label={t.moreMenu}
              tabIndex={-1}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : TRANSITIONS.MORE_PANEL_FADE } }}
              transition={{ duration: reduceMotion ? 0 : TRANSITIONS.MORE_PANEL_FADE }}
              className={`overflow-hidden absolute top-full left-3 mt-2 z-50 backdrop-blur-xl bg-[#06040d]/84 bg-gradient-to-b from-white/[0.04] to-transparent border border-white/[0.10] rounded-xl px-2 py-1.5 flex flex-col gap-0.5 shadow-[0_18px_48px_rgba(0,0,0,0.68)] focus:outline-none ${
                epilogueHush ? '' : 'pointer-events-auto'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/55 to-transparent"
              />
              {tucked.pause && (
                <button
                  data-testid="pause-toggle"
                  aria-pressed={!isPlaying}
                  aria-label={isPlaying ? t.pause : t.resume}
                  onClick={() => useBinaryStar.getState().setPlaying(!isPlaying)}
                  className="whisper-btn min-h-11 inline-flex items-center justify-start px-3 text-xs font-extralight tracking-widest"
                >
                  {isPlaying ? t.pause : t.resume}
                </button>
              )}
              <button
                data-testid="replay-opening"
                aria-label={t.replayOpening}
                onClick={() => {
                  // The echo guard (#109) rides along into the panel — reaching it
                  // already takes a deliberate open, but the guard costs nothing.
                  if (Date.now() - leftOpeningAt < REPLAY_MISTAP_GUARD_MS) return;
                  useBinaryStar.getState().setIntroComplete(false);
                }}
                className="whisper-btn min-h-11 inline-flex items-center justify-start px-3 text-xs font-extralight tracking-widest"
              >
                {t.replayOpening}
              </button>
              <button
                data-testid="language-toggle"
                onClick={() => setLanguage(language === 'en' ? 'ch' : 'en')}
                className="whisper-btn min-h-11 inline-flex items-center justify-start px-3 text-xs font-extralight tracking-widest"
              >
                {language === 'en' ? '中文' : 'EN'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Bottom hint — the lower edge (#88) holds the closing line of the full
          cinematic; the interaction pill sits above it so the line keeps the row.
          The row's fade shares the top bar's slower return budget (TRANSITIONS.
          TOP_BAR_EPILOGUE_RETURN): the interface leaves with the epilogue and
          comes back with it, one duration for both directions. */}
      <footer
        style={{ transitionDuration: `${TRANSITIONS.TOP_BAR_EPILOGUE_RETURN * 1000}ms` }}
        className={`absolute bottom-0 left-0 right-0 px-8 pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-8 pt-2 flex flex-col items-center gap-3 transition-opacity ${
          epilogueHush || hintsQuiet ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Keyboard entry to the two stars and the tail (#20, #88): the canvas
            itself is not focusable, so these triggers stay screen-reader reachable
            and only become visible when tabbed to. */}
        <div className="sr-only focus-within:not-sr-only pointer-events-auto flex items-center gap-3">
          <button
            data-testid="star-trigger-miraA"
            onClick={() => onSelectStar('miraA')}
            className="min-h-11 min-w-11 inline-flex items-center justify-center backdrop-blur-sm bg-white/5 border border-white/10 px-4 rounded-full text-xs tracking-[0.2em] text-white/55 font-extralight hover:text-white/85 transition-colors"
          >
            {t.miraA}
          </button>
          <button
            data-testid="star-trigger-miraB"
            onClick={() => onSelectStar('miraB')}
            className="min-h-11 min-w-11 inline-flex items-center justify-center backdrop-blur-sm bg-white/5 border border-white/10 px-4 rounded-full text-xs tracking-[0.2em] text-white/55 font-extralight hover:text-white/85 transition-colors"
          >
            {t.miraB}
          </button>
          <button
            data-testid="star-trigger-tail"
            onClick={() => onSelectStar('tail')}
            className="min-h-11 min-w-11 inline-flex items-center justify-center backdrop-blur-sm bg-white/5 border border-white/10 px-4 rounded-full text-xs tracking-[0.2em] text-white/55 font-extralight hover:text-white/85 transition-colors"
          >
            {t.tailLabel}
          </button>
        </div>
        <AnimatePresence mode="wait">
          {hintDismissed ? null : (
            <motion.div
              key="interaction-hint"
              data-testid="interaction-hint"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : TRANSITIONS.INTERACTION_HINT_EXIT } }}
              className="backdrop-blur-sm bg-white/5 border border-white/10 px-4 py-2 rounded-full"
            >
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse" />
                <span className="text-xs tracking-[0.2em] uppercase text-white/55 font-extralight">
                  {isMobile ? t.interactionHintMobile : t.interactionHint}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* 终幕那句 lives at the lower edge; the milestone hint borrows the row. */}
        <LowerEdge />
      </footer>
    </div>
  );
}
