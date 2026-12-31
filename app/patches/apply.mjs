/**
 * Corrections to packages that have no fixed release yet. Runs after every install, and again before an Android build.
 * It stops when a package no longer looks as expected, so that a correction is never lost without anyone noticing.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const modules = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules');
const PATCHES = [
  {
    /**
     * expo-audio 58.0.12 (59.0.4 is the same): it asks Android for the recording service first and only then notes that it waits
     * for the answer. When Android answers in between, the answer is lost and the recording fails after five seconds.
     * package.json builds expo-audio from source, because the package also ships a compiled copy without this change.
     */
    package: 'expo-audio', version: '58.0.12',
    file: 'android/src/main/java/expo/modules/audio/service/AudioRecordingServiceConnection.kt',
    changes: [
      [`        val serviceRunning = startServiceAndBind(appContext, reactContext, this, AudioRecordingService::class.java, AudioRecordingService.ACTION_START_RECORDING)

        if (!serviceRunning) {
          continuation.resumeWithException(AudioRecordingServiceException("Failed to start the recording service"))
          return@suspendCoroutine
        }

        transitionToState(ServiceBindingState.BINDING)
        bindingContinuation = continuation
        // Without a timeout, the promise would never settle if the system never calls back.
        startBindingTimeout()
`, `        // ORIVYN: ready for the answer before asking, because it can arrive on the main thread at once.
        transitionToState(ServiceBindingState.BINDING)
        synchronized(this) { bindingContinuation = continuation }
        // Without a timeout, the promise would never settle if the system never calls back.
        startBindingTimeout()

        val failure = try {
          if (startServiceAndBind(appContext, reactContext, this, AudioRecordingService::class.java, AudioRecordingService.ACTION_START_RECORDING)) null else "Failed to start the recording service"
        } catch (e: RuntimeException) {
          "Failed to start the recording service: \${e.message}"
        }
        if (failure != null) {
          cancelBindingTimeout()
          unbind()
          takeBindingContinuation()?.resumeWithException(AudioRecordingServiceException(failure))
        }
`],
      [`    takeBindingContinuation()?.resume(Unit)
    recordingServiceBinder = serviceBinder
    serviceBinder.service.appContext = appContext
`, `    // ORIVYN: the service first, then the go-ahead, because recording needs it at once.
    recordingServiceBinder = serviceBinder
    serviceBinder.service.appContext = appContext
    takeBindingContinuation()?.resume(Unit)
`],
    ],
  },
  {
    /**
     * llama.rn 0.13.0 writes every prompt to the phone's system log, as token numbers that anyone with the model file can turn
     * back into text: the question, and the passages of saved documents. Only the count is logged now.
     */
    package: 'llama.rn', version: '0.13.0',
    file: 'cpp/rn-completion.cpp',
    changes: [
      [`        // LOG tokens
        std::stringstream ss;
        ss << "\\n" << __func__ << ": prompt_tokens = ";
        for (auto& token : text_tokens) {
            ss << token << " ";
        }
        LOG_INFO("%s\\n", ss.str().c_str());
`, `        // ORIVYN: how many, never which.
        LOG_INFO("prompt tokens: %zu", num_prompt_tokens);
`],
      [`"failed to eval, n_eval: %d, n_past: %d, n_threads: %d, embd: %s",`, `"failed to eval, n_eval: %d, n_past: %d, n_threads: %d, embd: %.0s(not logged)", // ORIVYN`],
    ],
  },
];

for (const p of PATCHES) {
  const root = join(modules, p.package);
  if (!existsSync(root)) continue;
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (version !== p.version) throw new Error(`${p.package} is ${version}, but patches/apply.mjs was written for ${p.version}. Check whether the correction is still needed.`);
  const path = join(root, p.file), before = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  let text = before;
  for (const [from, to] of p.changes) {
    if (text.includes(to)) continue;
    if (!text.includes(from)) throw new Error(`${p.package}: the place to correct was not found in ${p.file}.`);
    text = text.replace(from, () => to);
  }
  if (text !== before) { writeFileSync(path, text); console.log(`Corrected ${p.package} ${version}`); }
}
