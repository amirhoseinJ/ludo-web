import { create } from 'zustand';
import { gameAudioEngine } from '../audio/gameAudio';

const AUDIO_STORAGE_KEY = 'ludo-audio-settings';

interface StoredAudioSettings {
  effectsEnabled: boolean;
  musicEnabled: boolean;
}

interface AudioStore {
  effectsEnabled: boolean;
  musicEnabled: boolean;
  initialized: boolean;
  initAudioSettings: () => void;
  toggleEffects: () => void;
  toggleMusic: () => void;
}

function readStoredSettings(): StoredAudioSettings | null {
  try {
    const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAudioSettings;
    if (typeof parsed.effectsEnabled !== 'boolean' || typeof parsed.musicEnabled !== 'boolean') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSettings(settings: StoredAudioSettings) {
  window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
}

export const useAudioStore = create<AudioStore>((set, get) => ({
  effectsEnabled: true,
  musicEnabled: true,
  initialized: false,

  initAudioSettings: () => {
    if (get().initialized) return;
    const stored = readStoredSettings();
    const nextState = stored ?? { effectsEnabled: true, musicEnabled: true };
    gameAudioEngine.installUnlockListeners();
    gameAudioEngine.updateSettings(nextState);
    set({ ...nextState, initialized: true });
  },

  toggleEffects: () => {
    const nextState = {
      effectsEnabled: !get().effectsEnabled,
      musicEnabled: get().musicEnabled,
    };
    writeStoredSettings(nextState);
    gameAudioEngine.updateSettings(nextState);
    set(nextState);
  },

  toggleMusic: () => {
    const nextState = {
      effectsEnabled: get().effectsEnabled,
      musicEnabled: !get().musicEnabled,
    };
    writeStoredSettings(nextState);
    gameAudioEngine.updateSettings(nextState);
    set(nextState);
  },
}));
