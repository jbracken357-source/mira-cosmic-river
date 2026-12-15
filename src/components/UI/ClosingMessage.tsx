import type { ReactNode } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useBinaryStar } from '../../hooks';
import { TRANSLATIONS } from '../../constants/translations';
import { TRANSITIONS } from '../../constants/animation';
import { epilogueToken, splitEpilogue } from '../../lib/lowerEdge';

// 「星尘」(en "starstuff") never breaks across lines: every occurrence rides in a
// no-wrap island of its own, so a narrow screen may wrap the line elsewhere but
// never inside the word.
function protectToken(line: string, token: string): ReactNode {
  const parts = line.split(token);
  if (parts.length === 1) return line;
  const nodes: ReactNode[] = [];
  parts.forEach((part, index) => {
    nodes.push(part);
    if (index < parts.length - 1) {
      nodes.push(
        <span key={index} className="whitespace-nowrap">
          {token}
        </span>,
      );
    }
  });
  return nodes;
}

// The epilogue line. Pure render: the frame loop is the epilogue's only clock-driven
// writer (it publishes epilogueText alongside epilogueVisible), and any intentional
// input clears both in the same event — there is nothing left to poll here.
//
// #88: the line breaks after the 句号 (en: after "starstuff.") so the second line
// opens with 「而我的星尘」; it enters in about 0.8s and leaves faster when the
// viewer interrupts.
export default function ClosingMessage() {
  const language = useBinaryStar((state) => state.language);
  const introComplete = useBinaryStar((state) => state.introComplete);
  const epilogueText = useBinaryStar((state) => state.epilogueText);
  const t = TRANSLATIONS[language];
  const reduceMotion = Boolean(useReducedMotion());

  // Unmount rather than playing an exit fade — replay must not leave the epilogue over the opening.
  if (!introComplete) return null;

  const [line1, line2] = splitEpilogue(t.closingMessage, language);
  const token = epilogueToken(language);

  return (
    <AnimatePresence>
      {epilogueText && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : TRANSITIONS.EPILOGUE_EXIT } }}
          transition={{ duration: reduceMotion ? 0 : TRANSITIONS.EPILOGUE_ENTER }}
          className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none pl-[max(2rem,env(safe-area-inset-left))] pr-[max(2rem,env(safe-area-inset-right))]"
        >
          {/* Soft legibility dusk + understated warm starlight radial bloom behind the epilogue */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_62%_42%_at_50%_50%,rgba(4,2,10,0.62),transparent_75%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_44%_28%_at_50%_50%,rgba(255,212,150,0.085),rgba(167,139,250,0.035)_46%,transparent_72%)]" />
          <div className="relative flex flex-col items-center">
            <motion.div
              aria-hidden="true"
              initial={reduceMotion ? false : { scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{
                duration: reduceMotion ? 0 : 0.85,
                ease: [0.16, 1, 0.3, 1],
              }}
              style={{ transformOrigin: 'center' }}
              className="w-20 md:w-28 h-px mb-5 bg-gradient-to-r from-transparent via-[#f6d699]/65 to-transparent"
            />
            <motion.p
              data-testid="epilogue-text"
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduceMotion ? 0 : TRANSITIONS.EPILOGUE_ENTER }}
              className="relative font-epilogue text-white/80 text-xl md:text-3xl max-w-xl px-8 text-center leading-relaxed"
              style={{
                textShadow:
                  '0 2px 22px rgba(0, 0, 0, 0.88), 0 0 36px rgba(254, 243, 199, 0.22)',
              }}
            >
              <motion.span
                data-testid="epilogue-line-1"
                initial={reduceMotion ? false : { opacity: 0, y: 8, filter: 'blur(6px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                transition={{
                  duration: reduceMotion ? 0 : TRANSITIONS.EPILOGUE_ENTER,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="block"
              >
                {protectToken(line1, token)}
              </motion.span>
              <motion.span
                data-testid="epilogue-line-2"
                initial={reduceMotion ? false : { opacity: 0, y: 10, filter: 'blur(6px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                transition={{
                  duration: reduceMotion ? 0 : 0.82,
                  delay: reduceMotion ? 0 : 0.58,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="block mt-1.5"
              >
                {protectToken(line2, token)}
              </motion.span>
            </motion.p>
            <motion.div
              aria-hidden="true"
              initial={reduceMotion ? false : { scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{
                duration: reduceMotion ? 0 : 0.85,
                delay: reduceMotion ? 0 : 0.72,
                ease: [0.16, 1, 0.3, 1],
              }}
              style={{ transformOrigin: 'center' }}
              className="w-14 md:w-20 h-px mt-5 bg-gradient-to-r from-transparent via-[#f6d699]/50 to-transparent"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
