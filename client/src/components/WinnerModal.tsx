import { motion } from 'framer-motion';
import { COLOR_CLASSES } from '../utils/constants';
import { Player } from '../types/game';

interface WinnerModalProps {
  winner: Player;
  onClose: () => void;
}

export default function WinnerModal({ winner, onClose }: WinnerModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 bg-black/45 backdrop-blur-sm flex items-center justify-center z-50 p-4"
    >
      <motion.div
        initial={{ scale: 0.5, rotate: -10 }}
        animate={{ scale: 1, rotate: 0 }}
        className="theme-panel relative rounded-[28px] p-8 max-w-md w-full text-center"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-9 h-9 rounded-full theme-btn-muted flex items-center justify-center"
          aria-label="Close winner overlay"
          title="Close"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current stroke-[2.4]">
            <path d="M6 6 18 18" />
            <path d="M18 6 6 18" />
          </svg>
        </button>

        <motion.div
          animate={{ rotate: [0, 8, -8, 0] }}
          transition={{ repeat: Infinity, duration: 2 }}
          className="text-5xl font-black tracking-[0.28em] mb-5 theme-subtle"
        >
          WIN
        </motion.div>

        <h2 className="theme-title text-3xl font-bold mb-4">Winner!</h2>

        <div className="flex items-center justify-center gap-4 mb-6">
          <div className={`w-20 h-20 rounded-full ${COLOR_CLASSES[winner.color]} flex items-center justify-center text-white text-3xl font-bold shadow-lg`}>
            {winner.name[0].toUpperCase()}
          </div>
          <div className="text-left">
            <div className="theme-title text-2xl font-bold">{winner.name}</div>
            <div className="theme-subtle capitalize">{winner.color}</div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
