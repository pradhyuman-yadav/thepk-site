import { Pause, Play } from '@phosphor-icons/react';
import { useBackdropMotion } from '../hooks/useBackdropMotion';
import { prefersReducedMotion } from '../utils/wordWipe';

/** Stops and starts the background words that keep changing. Hidden when the system asks for less motion: they never change then. */
const MotionToggle = () => {
  const { paused, togglePaused } = useBackdropMotion();
  if (prefersReducedMotion()) return null;
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      className="dark-mode-toggle"
      onClick={togglePaused}
      aria-label={paused ? 'Let background words change' : 'Stop background words changing'}
    >
      <Icon size={18} weight="regular" aria-hidden="true" />
    </button>
  );
};

export default MotionToggle;
