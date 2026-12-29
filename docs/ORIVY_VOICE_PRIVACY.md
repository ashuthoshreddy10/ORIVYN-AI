# Orivy Voice: privacy

**Off until you turn it on.** Neither the wake phrase nor listening in the background is on after installing. Before the background service starts for the first time, the app says what it does and asks.

| Sound | Where it goes | How long it stays |
|---|---|---|
| While waiting for "Hey Orivy" | one buffer in the phone's memory, looked at by two small networks on the phone | The sound is overwritten within a tenth of a second. What stays for a second and a half is how loud each of 40 pitch ranges was, for the second look at the phrase. Somebody with the tools could make rough speech from that, so it is treated like sound: only in memory, never written or sent, overwritten all the time and emptied when listening stops |
| From the phrase to the end of your request | the phone's memory | until it was written down, at most 40 seconds of sound; then overwritten with zeros |
| The same, if you turned on "Let my hub write it down" | your own hub, over your connection to it | the hub's memory, for the moment of writing it down. Not stored, not logged |

The **listening record** (*Settings, Orivy Voice, How it went*) keeps numbers and times: how long it listened, how often it was woken, what interrupted it. No words and no sound. It stays on the phone, and *Start again* there deletes it.

Nothing of the sound is written to a file, and none of it goes to ORIVYN's makers, to Google or to Apple. Android's and Apple's recognisers are used only in the form that both promise to run on the phone.

**The words** of a question are saved under Assistant, like typed ones, and can be deleted there. A request such as "remind me" leaves only the reminder. If you use a hub with an outside AI provider and have allowed that, questions go there as typed ones do.

## You can always see it

- A notification stays for as long as the service runs. Its text comes from the microphone's real state: listening, paused and why, or not available.
- Android shows its green dot and iPhone its orange one. ORIVYN cannot hide them and does not try.
- A sound and the panel say when a request is being taken down.

## You can always stop it

"Stop listening" in the notification, the switch under Settings, Orivy Voice, or "Hey Orivy, stop listening". Each closes the microphone at once. Taking away the microphone permission in the system settings does too.

## Other people

People near you did not agree to anything. That is why nothing is kept before the phrase, and why ORIVYN has no mode that records without the recording screen or a conversation you started.

## As the phone's assistant

If you choose ORIVYN as the assistant, Android would offer it the text and a picture of the app you are using. ORIVYN refuses both. Android also makes its recogniser the one for all apps; ORIVYN hands those requests on to the phone's own recogniser and does not look at them.
