/**
 * Orivy Voice as a state machine. Every change of state goes through `next`, so that what the screen, the notification and the sounds
 * show is always what is really happening, and a late answer from an earlier turn cannot move a session that has ended.
 */
export const STATES = ['DISABLED', 'IDLE', 'ARMED', 'WAKE_WORD_DETECTED', 'ACTIVATION_FEEDBACK', 'LISTENING', 'TRANSCRIBING', 'UNDERSTANDING', 'PLANNING_ACTION',
  'AWAITING_CONFIRMATION', 'EXECUTING', 'RESPONDING', 'FOLLOW_UP', 'STOPPED', 'INTERRUPTED', 'ERROR'] as const;
export type VoiceState = (typeof STATES)[number];
export type VoiceEvent =
  | 'ENABLE' | 'DISABLE' | 'ARM' | 'DISARM' | 'WAKE' | 'ACTIVATE' | 'FEEDBACK' | 'LISTEN' | 'SPEECH_END' | 'SILENCE' | 'TRANSCRIPT' | 'NOTHING_HEARD' | 'PLAN'
  | 'CONFIRM' | 'EXECUTE' | 'REPLY' | 'DONE' | 'SPOKEN' | 'FOLLOW' | 'SPEECH_START' | 'STOP' | 'INTERRUPT' | 'RESUME' | 'FAIL' | 'RECOVER';

/** In a session: something was asked, is being worked on, or may still follow. */
export const ACTIVE: readonly VoiceState[] = ['WAKE_WORD_DETECTED', 'ACTIVATION_FEEDBACK', 'LISTENING', 'TRANSCRIBING', 'UNDERSTANDING', 'PLANNING_ACTION', 'AWAITING_CONFIRMATION', 'EXECUTING', 'RESPONDING', 'FOLLOW_UP'];
/** Speech is being taken down in these states and in no others. In ARMED only the wake phrase is looked for, and nothing is kept. */
export const CAPTURING: readonly VoiceState[] = ['LISTENING', 'AWAITING_CONFIRMATION', 'FOLLOW_UP'];
export const isActive = (s: VoiceState): boolean => ACTIVE.includes(s);

const TABLE: Record<VoiceState, Partial<Record<VoiceEvent, VoiceState>>> = {
  DISABLED: { ENABLE: 'IDLE' },
  IDLE: { ARM: 'ARMED', ACTIVATE: 'ACTIVATION_FEEDBACK' },
  ARMED: { WAKE: 'WAKE_WORD_DETECTED', ACTIVATE: 'ACTIVATION_FEEDBACK', DISARM: 'IDLE' },
  WAKE_WORD_DETECTED: { FEEDBACK: 'ACTIVATION_FEEDBACK' },
  ACTIVATION_FEEDBACK: { LISTEN: 'LISTENING' },
  LISTENING: { SPEECH_END: 'TRANSCRIBING', SILENCE: 'STOPPED' },
  TRANSCRIBING: { TRANSCRIPT: 'UNDERSTANDING', NOTHING_HEARD: 'RESPONDING' },
  UNDERSTANDING: { PLAN: 'PLANNING_ACTION', REPLY: 'RESPONDING' },
  PLANNING_ACTION: { CONFIRM: 'AWAITING_CONFIRMATION', EXECUTE: 'EXECUTING', REPLY: 'RESPONDING' },
  AWAITING_CONFIRMATION: { EXECUTE: 'EXECUTING', REPLY: 'RESPONDING', SILENCE: 'STOPPED', TRANSCRIPT: 'UNDERSTANDING', WAKE: 'WAKE_WORD_DETECTED' },
  EXECUTING: { DONE: 'RESPONDING' },
  // The wake phrase cuts an answer short: that is how it is interrupted by voice.
  RESPONDING: { SPOKEN: 'STOPPED', FOLLOW: 'FOLLOW_UP', WAKE: 'WAKE_WORD_DETECTED', ACTIVATE: 'ACTIVATION_FEEDBACK' },
  FOLLOW_UP: { SPEECH_START: 'LISTENING', SILENCE: 'STOPPED', WAKE: 'WAKE_WORD_DETECTED', ACTIVATE: 'ACTIVATION_FEEDBACK' },
  STOPPED: { ARM: 'ARMED', DISARM: 'IDLE', ACTIVATE: 'ACTIVATION_FEEDBACK' },
  INTERRUPTED: { RESUME: 'IDLE', ACTIVATE: 'ACTIVATION_FEEDBACK' },
  ERROR: { RECOVER: 'IDLE', ACTIVATE: 'ACTIVATION_FEEDBACK' },
};

/** The state after an event, or null when the event means nothing in this state and has to be ignored. */
export function next(state: VoiceState, event: VoiceEvent): VoiceState | null {
  if (event === 'DISABLE') return state === 'DISABLED' ? null : 'DISABLED';
  if (state === 'DISABLED') return TABLE.DISABLED[event] ?? null;
  if (event === 'STOP') return isActive(state) ? 'STOPPED' : null;
  if (event === 'INTERRUPT') return state === 'INTERRUPTED' || state === 'ERROR' ? null : 'INTERRUPTED';
  if (event === 'FAIL') return state === 'ERROR' ? null : 'ERROR';
  return TABLE[state][event] ?? null;
}
