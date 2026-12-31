import { useEffect, useState } from 'react';
import { forSpeech, languageOf } from '@core/language';
import native from '@native';
import { getState } from './app';

/** Reads one text aloud. Whatever was being read stops, also when the screen closes. */
export function useSpeech(onError: (e: unknown) => void): { speaking: boolean; toggle: (text: string) => void } {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => native.stopSpeaking(), []);
  return {
    speaking,
    toggle: (text) => {
      if (speaking) { native.stopSpeaking(); return; }
      setSpeaking(true);
      const say = forSpeech(text);
      native.speak(say, languageOf(say), getState().settings.voice.names[languageOf(say)] ?? null, getState().settings.voice.rate).catch(onError).finally(() => setSpeaking(false));
    },
  };
}
