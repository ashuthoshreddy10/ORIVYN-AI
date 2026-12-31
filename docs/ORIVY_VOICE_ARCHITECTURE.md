# Orivy Voice: architecture

```mermaid
flowchart LR
  mic[Microphone] --> ear["Ear<br/>one reader, memory only"]
  ear --> wake["WakeWordEngine<br/>phrase and speech"]
  wake -->|wake, speech start and end| session["VoiceSession<br/>state machine"]
  ear -->|sound of one request| words["Words: phone's recogniser,<br/>Whisper on the phone, or own hub"]
  words --> session
  session --> brain["Brain"]
  brain --> read["read(): intent and plan"]
  read --> judge["judge(): policy"]
  judge -->|run or ask| act["act(): the app's own database,<br/>or a registered phone action"]
  judge -->|no valid request| shown["Shown at most, never spoken or kept.<br/>The session ends"]
  act --> say["Reply: spoken and shown"]
  say --> session
```

## Where things are

| Part (name in the request) | File |
|---|---|
| Wake phrase (`WakeWordEngine`) | `Wake.kt`, `Wake.swift` |
| Microphone, end of speech | `Ear.kt`, `Ear.swift` |
| End of a request, tries after a failure, listening record | `Care.kt`, `Endpointer.swift` |
| Android service, notification, events | `Listening.kt` |
| Android assistant role and its panel | `Assistant.kt` |
| Live words on the phone | `Dictation.kt`, `Ear.swift` |
| States | `core/voice/states.ts` |
| Session | `core/voice/session.ts` |
| `VoiceIntentResolver` | `core/voice/intent.ts`, `orders.ts` (Hindi, Telugu), `when.ts`, `numbers.ts`, `sounds.ts` |
| Words the recogniser mixes up | `core/voice/misheard.ts`; for Hindi also a list of words given to Whisper beforehand, `hint.ts` |
| Yes, no and doubt | `core/voice/answers.ts` |
| `VoiceActionPlanner` | `Plan` in `intent.ts`, `settle` in `brain.ts` |
| `VoiceActionRegistry` | `core/voice/actions.ts` |
| `VoicePermissionEngine` | `core/voice/policy.ts` |
| `VoiceExecutionEngine` | `run` and `act` in `core/voice/brain.ts` |
| `VoiceResponseGenerator` | `core/voice/phrases.ts` |
| Connection to the app | `src/lib/voice.ts` |
| Screens | `src/ui/voice.tsx`, `src/app/voice.tsx`, `src/app/settings/voice.tsx` |
| Siri, Shortcuts, Action Button | `plugins/OrivyIntents.swift` |
| Hub endpoint | `POST /v1/ai/speech` in `hub/orivyn/api.py` |

Everything in `core/voice` is plain TypeScript without a phone behind it, so all of it is tested on a computer.

## States

`DISABLED, IDLE, ARMED, WAKE_WORD_DETECTED, ACTIVATION_FEEDBACK, LISTENING, TRANSCRIBING, UNDERSTANDING, PLANNING_ACTION, AWAITING_CONFIRMATION, EXECUTING, RESPONDING, FOLLOW_UP, STOPPED, INTERRUPTED, ERROR`. One table says which event leads where; an event that does not belong is ignored. Every conversation has a number, and an answer that arrives after its conversation has ended is thrown away.

ARMED is shown only after the phone has confirmed that the microphone is open. The notification reads the microphone's state itself and does not trust JavaScript.

## What a session may do

A session begins with the wake phrase or with a finger, and both only open the microphone. **Neither is a request.** A television can say the phrase, and people near a phone go on talking after a tap.

| Heard | After the wake phrase | After a tap on the microphone |
|---|---|---|
| A valid request: put to the phone, read by the fixed rules, and about something that exists | answered aloud, or asked about aloud | answered aloud, or asked about **on the screen** |
| Only mentioned ("I need to buy stamps"), guessed by a language model, or a question that saved things fit only in part | nothing | a card without a word, which only its button agrees to |
| Anything else: talk, a greeting, no words at all | nothing | a line on the screen |

- "Nothing" and "a line" mean: not a word aloud, no conversation saved, no second listening. The session is over.
- Whatever ends a session other than a valid answer (silence, a refusal, stop, a call, half a minute without an agreement) drops its sound, its words and its context. Words that are still being written down belong to nothing any more.
- A spoken question that is cut off before its answer leaves no conversation behind (`converseAloud`).
- What this costs: requests that are only hinted at are not taken after the wake phrase, and people have to agree to every change.

What it cannot do: a sentence near the phone that is word for word a request ("Call 911" in a film) looks like one. After a mistaken wake it would be asked about aloud. It would still change nothing.

## From the phrase to the first word

The ear does not wait for the app. From the moment it hears the phrase it keeps what follows, for at most 12 seconds, and plays the sound. If Android had put the app to sleep, JavaScript starts meanwhile (`TaskService`) and finds the request already there, even a finished one. So "Hey Orivy, remind me to..." can be said in one breath.

## Safety

A language model can suggest an action, never run one.

1. Rules read the request first. Only an order they do not know goes to the language model, which may answer only with one of a few harmless actions, and only with words the person really said.
2. `checkAction` accepts only actions on the list, with complete and valid fields, and nothing extra.
3. `judge` decides, without any model:

| Class | Examples | Result |
|---|---|---|
| A, only reads | answers, briefing, opening a screen | runs, if it is a valid request |
| B, can be taken back | add or move a task, note, expense, timer | always asks. The button agrees, or the words that name the change |
| C, deletes or leaves the app; also recording, and several changes at once | delete, call, message, share | always asks, and **only a tap on the button of that question agrees** |
| D, money | pay, transfer, buy | never |

4. **A question belongs to one plan, one target and one conversation.** It has a number that no other question ever gets; its button carries that number and does nothing for any other. It lapses after 30 seconds, whatever is heard meanwhile, and with the conversation, a new wake phrase, a call or the lock.
   - *By voice* only a change of class B can be agreed to, and only by naming it: "Yes, add it". The words must begin with a yes, name what will be done, and hold nothing else but the title. The app says once, with the question, what counts. A bare "yes", "okay", "do it", other talk and a late answer agree to nothing and get no answer; it only waits. A guess is agreed to by its button alone.
   - A refusal, in any words, always counts, and takes what follows it in the same breath with it. Calling something off does no harm, whoever says it.
   - The answer is read by fixed rules only, never by a model. No recogniser's text and no voice is taken as proof of who speaks. `tests/voice-safety.test.ts` tries this in three languages against every action that asks.
5. Correcting misheard words can never make a yes, and never a word that deletes. A task whose name was heard one letter off is found, but always asked about first.
6. "Done" is said only after the database or the phone has confirmed it. When one step of several fails, the earlier ones are undone.
7. Calling opens the dialler and messages open the messages app; the last tap is the person's.
8. On a locked phone, or while ORIVYN's own lock is closed, new things are taken down, but nothing saved is read out, changed or deleted.

## Decisions

- **A small network that never rests and a larger one that rarely works.** The small one also tells speech from silence, which ends a request; a separate one for that would double the work for the same sound. The larger one runs only in the moments when the small one reacts, so its size costs almost no battery.
- **No streaming recogniser of our own.** Live words come from the phone's recogniser where it exists. Whisper needs the whole request.
- **The hub writes requests down only after the person has turned that on**, because it means that sound leaves the phone.
- **A conversation is saved only when a valid question was answered**, in the same place as typed questions.
- **There is no setting for "ask before every change" any more**, because it is always so.
- **The words of the recogniser are not used to check the wake phrase a second time.** With the present model "Hey Orivy" comes back as "Hey already" or "Heori" from computer voices, so a check would turn away many real calls.
- **Speaker recognition is not included.** A voice can be imitated and must not be a key; the lock protects what is private.
