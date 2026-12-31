# Third-party notices

ORIVYN's own code is licensed under Apache-2.0. It uses the work below under the licences named, unmodified except for small corrections to expo-audio and llama.rn (both MIT) in `app/patches/apply.mjs`. The full texts ship inside each package.

## Main components

| Component | Where | Licence |
|---|---|---|
| [Docling](https://github.com/docling-project/docling) | hub | MIT |
| [RapidOCR](https://github.com/RapidAI/RapidOCR) with [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) models | hub | Apache-2.0 |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [pywhispercpp](https://github.com/absadiki/pywhispercpp), [whisper.rn](https://github.com/mybigday/whisper.rn) | hub, phone | MIT |
| [llama.cpp](https://github.com/ggml-org/llama.cpp), [llama.rn](https://github.com/mybigday/llama.rn) | hub, phone | MIT |
| [SQLCipher](https://github.com/sqlcipher/sqlcipher) Community Edition, through expo-sqlite | phone | BSD-3-Clause, © Zetetic LLC |
| [React Native](https://github.com/facebook/react-native), [Expo](https://github.com/expo/expo) | phone | MIT |
| [PostgreSQL](https://www.postgresql.org) | hub | PostgreSQL Licence |

## Google ML Kit

Text recognition and document scanning on the phone use Google ML Kit. It is free of charge but **not open source**. Its use is subject to the [ML Kit terms](https://developers.google.com/ml-kit/terms). Recognition runs on the phone. The build removes ML Kit's usage reporting component.

## FFmpeg

The hub decodes audio with PyAV, whose packages contain FFmpeg libraries. FFmpeg reports itself as LGPL version 3 or later, and the packages also bundle the x264 and x265 encoders, which are GPL version 2 or later. ORIVYN only decodes and calls neither encoder. This does not affect running a hub for yourself. Anyone who *distributes* a built hub image must follow FFmpeg's licence too.

## Models

They are downloaded separately and are not part of this repository.

| Model | Source | Licence |
|---|---|---|
| Qwen3.5 0.8B (2B until December 2026), GGUF | Alibaba Cloud; conversions by ggml-org and Unsloth | Apache-2.0 |
| Gemma 4 E2B and EmbeddingGemma 2, GGUF | Google DeepMind; conversions by ggml-org | Apache-2.0 |
| Whisper small for Telugu and for Hindi | OpenAI, trained further by vasista22 (IIT Madras); converted by `scripts/convert_speech.py` | Apache-2.0 |
| bge-small-en-v1.5, GGUF | BAAI; conversion by ggml-org | MIT |
| Whisper tiny and base | OpenAI; conversion by ggerganov | MIT |
| PP-OCRv6, PP-OCRv5 for Telugu and Devanagari | PaddlePaddle; conversion by RapidAI | Apache-2.0 |

## Training data of the "Hey Orivy" network

The network in the app was trained by this project from scratch. It contains none of the sound below, which is not part of this repository.

| Data | Source | Licence |
|---|---|---|
| Synthetic voices LibriTTS-R and VCTK for Piper | rhasspy; LibriTTS-R by Google, VCTK by the University of Edinburgh | CC BY 4.0 |
| Synthetic voices of Kokoro 82M | hexgrad; conversion by sherpa-onnx | Apache-2.0 |
| Synthetic Telugu voices venkatesh and padmavathi for Piper (venkatesh in the training, padmavathi in tests only) | rhasspy; IndicVoices-R by AI4Bharat | CC BY 4.0 |
| LibriSpeech | Vassil Panayotov and others, OpenSLR 12 | CC BY 4.0 |
| FLEURS, Hindi and Telugu | Google | CC BY 4.0 |
| AMI Meeting Corpus | University of Edinburgh and others | CC BY 4.0 |
| MUSAN, noise and music | David Snyder and others, OpenSLR 17 | CC BY 4.0 and public domain |
| Room Impulse Response and Noise Database | OpenSLR 28 | Apache-2.0 |

Used only for measuring, never for training: the Piper voices pratham, priyamvada, rohan, meera and maya (their licences do not allow every use). CMU ARCTIC, English read by five people from India (Carnegie Mellon University, free to use with its notice), is used for measuring; one of the five also took part in training networks for the phrase that were compared but are not in ORIVYN, and half of the sentences of three others in training an English speech recogniser that is not in ORIVYN either. The other half and the other two people are kept for measuring it. `wakeword/spoken.py` uses piper-tts (GPL-3.0) and espeak-ng on the developer's computer to pronounce test sentences. Neither is a part of ORIVYN.

## Font

Hanken Grotesk, © The Hanken Grotesk Project Authors, SIL Open Font License 1.1.

## Test material

`hub/tests/fixtures/jfk.wav` is an excerpt from John F. Kennedy's 1961 inaugural address, in the public domain, taken from the whisper.cpp samples. `hub/tests/fixtures/hindi.wav` is a sentence from [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google, CC BY 4.0, unchanged apart from the file format. All other sample documents are invented.

The lists below are produced by `scripts/notices.py`.

## App packages (npm, without development tools)

546 packages.

**MIT** (487): 2g 1.0.1, @babel/code-frame 7.29.20, @babel/compat-data 7.29.17, @babel/core 7.29.21, @babel/generator 7.29.21, @babel/helper-annotate-as-pure 7.29.17, @babel/helper-compilation-targets 7.29.17, @babel/helper-create-class-features-plugin 7.29.20, @babel/helper-create-regexp-features-plugin 7.29.20, @babel/helper-define-polyfill-provider 0.6.8, @babel/helper-globals 7.29.17, @babel/helper-member-expression-to-functions 7.29.18, @babel/helper-module-imports 7.29.17, @babel/helper-module-transforms 7.29.20, @babel/helper-optimise-call-expression 7.29.17, @babel/helper-plugin-utils 7.29.17, @babel/helper-remap-async-to-generator 7.29.17, @babel/helper-replace-supers 7.29.17, @babel/helper-skip-transparent-expression-wrappers 7.29.17, @babel/helper-string-parser 7.29.20, @babel/helper-validator-identifier 7.29.20, @babel/helper-validator-option 7.29.17, @babel/helper-wrap-function 7.29.18, @babel/helpers 7.29.20, @babel/parser 7.29.21, @babel/plugin-proposal-decorators 7.29.17, @babel/plugin-proposal-export-default-from 7.29.17, @babel/plugin-syntax-decorators 7.29.17, @babel/plugin-syntax-dynamic-import 7.8.3, @babel/plugin-syntax-export-default-from 7.29.17, @babel/plugin-syntax-flow 7.29.17, @babel/plugin-syntax-jsx 7.29.17, @babel/plugin-syntax-nullish-coalescing-operator 7.8.3, @babel/plugin-syntax-optional-chaining 7.8.3, @babel/plugin-syntax-typescript 7.29.17, @babel/plugin-transform-arrow-functions 7.29.17, @babel/plugin-transform-async-generator-functions 7.29.18, @babel/plugin-transform-async-to-generator 7.29.17, @babel/plugin-transform-block-scoping 7.29.20, @babel/plugin-transform-class-properties 7.29.17, @babel/plugin-transform-class-static-block 7.29.17, @babel/plugin-transform-classes 7.29.20, @babel/plugin-transform-destructuring 7.29.17, @babel/plugin-transform-export-namespace-from 7.29.17, @babel/plugin-transform-flow-strip-types 7.29.17, @babel/plugin-transform-for-of 7.29.17, @babel/plugin-transform-logical-assignment-operators 7.29.17, @babel/plugin-transform-modules-commonjs 7.29.17, @babel/plugin-transform-named-capturing-groups-regex 7.29.17, @babel/plugin-transform-nullish-coalescing-operator 7.29.17, @babel/plugin-transform-object-rest-spread 7.29.17, @babel/plugin-transform-optional-catch-binding 7.29.17, @babel/plugin-transform-optional-chaining 7.29.17, @babel/plugin-transform-parameters 7.29.20, @babel/plugin-transform-private-methods 7.29.17, @babel/plugin-transform-private-property-in-object 7.29.17, @babel/plugin-transform-react-display-name 7.29.17, @babel/plugin-transform-react-jsx 7.29.17, @babel/plugin-transform-react-jsx-development 7.29.17, @babel/plugin-transform-react-jsx-self 7.29.7, @babel/plugin-transform-react-jsx-source 7.29.7, @babel/plugin-transform-react-pure-annotations 7.29.17, @babel/plugin-transform-regenerator 7.29.20, @babel/plugin-transform-runtime 7.29.20, @babel/plugin-transform-shorthand-properties 7.29.17, @babel/plugin-transform-template-literals 7.29.17, @babel/plugin-transform-typescript 7.29.20, @babel/plugin-transform-unicode-regex 7.29.17, @babel/preset-typescript 7.29.17, @babel/runtime 7.29.20, @babel/template 7.29.17, @babel/traverse 7.29.20, @babel/types 7.29.20, @expo/cli 58.1.27, @expo/code-signing-certificates 0.0.7, @expo/config 58.0.14, @expo/config-plugins 58.0.15, @expo/config-types 58.0.3, @expo/devcert 1.2.2, @expo/devtools 58.0.2, @expo/dom-webview 58.0.2, @expo/env 2.6.0, @expo/fingerprint 0.22.0, @expo/image-utils 0.12.7, @expo/inline-modules 0.2.12, @expo/json-file 11.2.1, @expo/local-build-cache-provider 58.0.14, @expo/log-box 58.0.16, @expo/log-box-utils 58.0.2, @expo/metro 58.1.1, @expo/metro-config 58.0.29, @expo/metro-file-map 58.0.10, @expo/metro-runtime 58.0.19, @expo/modules-macros-win32-x64 0.33.0, @expo/osascript 2.8.1, @expo/package-manager 1.14.2, @expo/platforms 58.0.1, @expo/plist 0.10.3, @expo/prebuild-config 58.0.22, @expo/require-utils 58.0.6, @expo/router-server 58.0.28, @expo/schema-utils 58.0.3, @expo/sdk-runtime-versions 1.0.1, @expo/spawn-async 1.8.0, @expo/sudo-prompt 9.3.2, @expo/ws-tunnel 2.1.2, @expo/xcpretty 4.4.7, @jest/schemas 29.6.3, @jest/types 29.6.3, @jridgewell/gen-mapping 0.3.13, @jridgewell/remapping 2.3.5, @jridgewell/resolve-uri 3.1.3, @jridgewell/source-map 0.3.11, @jridgewell/sourcemap-codec 1.6.0, @jridgewell/trace-mapping 0.3.31, @noble/ciphers 2.5.0, @noble/hashes 2.5.1, @noxcturnal/noxcturnal-win32-x64-msvc 0.2.3, @oxc-project/types 0.154.0, @radix-ui/react-collection 1.2.4, @radix-ui/react-compose-refs 1.1.7, @radix-ui/react-context 1.3.2, @radix-ui/react-direction 1.2.2, @radix-ui/react-id 1.1.7, @radix-ui/react-presence 1.1.15, @radix-ui/react-primitive 2.2.4, @radix-ui/react-roving-focus 1.2.6, @radix-ui/react-slot 1.5.4, @radix-ui/react-tabs 1.2.6, @radix-ui/react-use-callback-ref 1.1.7, @radix-ui/react-use-controllable-state 1.3.4, @radix-ui/react-use-effect-event 0.0.7, @radix-ui/react-use-is-hydrated 0.1.5, @radix-ui/react-use-layout-effect 1.1.6, @radix-ui/utils 0.0.6, @react-native/asset-utils 0.88.2, @react-native/babel-plugin-codegen 0.88.2, @react-native/babel-preset 0.88.2, @react-native/codegen 0.88.2, @react-native/community-cli-plugin 0.88.2, @react-native/debugger-shell 0.88.2, @react-native/dev-middleware 0.88.2, @react-native/gradle-plugin 0.88.2, @react-native/js-polyfills 0.88.2, @react-native/metro-babel-transformer 0.88.2, @react-native/metro-config 0.88.2, @react-native/normalize-colors 0.88.1, @react-native/normalize-colors 0.88.2, @react-native/virtualized-lists 0.88.2, @sinclair/typebox 0.27.12, @types/babel__core 7.20.5, @types/babel__generator 7.27.1, @types/babel__template 7.4.4, @types/babel__traverse 7.28.0, @types/connect 3.4.38, @types/emscripten 1.41.6, @types/istanbul-lib-coverage 2.0.6, @types/istanbul-lib-report 3.0.3, @types/istanbul-reports 3.0.4, @types/node 22.20.8, @types/react 19.3.4, @types/react-test-renderer 19.3.1, @types/source-map 0.5.2, @types/ws 7.4.7, @types/yargs 17.0.35, @types/yargs-parser 21.0.3, @xmldom/xmldom 0.8.15, @xmldom/xmldom 0.9.12, abort-controller 3.0.0, accepts 1.3.9, accepts 2.0.0, acorn 8.19.2, agent-base 7.1.4, agent-cli-detector 0.1.8, anser 1.4.10, ansi-escapes 4.3.2, ansi-regex 4.1.1, ansi-regex 5.0.1, ansi-styles 3.2.1, ansi-styles 4.3.0, ansi-styles 5.2.0, arg 5.0.2, asap 2.0.6, await-lock 2.2.2, babel-plugin-polyfill-corejs2 0.4.17, babel-plugin-polyfill-corejs3 0.13.0, babel-plugin-polyfill-regenerator 0.6.8, babel-plugin-react-compiler 1.0.0, babel-plugin-react-native-web 0.21.4, babel-plugin-transform-flow-enums 0.0.2, babel-preset-expo 58.0.32, badgin 1.2.3, balanced-match 4.0.4, barcode-detector 3.2.6, base64-js 1.5.1, bplist-creator 0.1.0, bplist-parser 0.3.1, brace-expansion 5.1.6, browserslist 4.30.0, bser 2.1.2, buffer 6.0.3, buffer-from 1.1.2, bytes 3.1.2, camelcase 6.3.0, chalk 2.4.2, chalk 4.1.2, ci-info 3.9.0, cli-cursor 2.1.0, cli-spinners 2.9.2, client-only 0.0.1, clone 1.0.4, color-convert 1.9.3, color-convert 2.0.1, color-name 1.1.3, color-name 1.1.4, commander 12.1.0, commander 2.20.3, commander 7.2.0, compressible 2.0.18, compression 1.8.2, connect 3.7.0, content-type 2.1.0, convert-source-map 2.0.0, core-js-compat 3.52.0, cross-spawn 7.1.2, css-tree 1.1.3, csstype 3.2.4, debug 2.6.9, debug 3.2.7, debug 4.4.3, defaults 1.0.4, define-lazy-prop 2.0.0, depd 2.0.0, destroy 1.2.0, dnssd-advertise 1.1.6, dom-serializer 2.0.0, ee-first 1.1.1, emoji-regex 8.0.0, encodeurl 1.0.4, encodeurl 2.0.3, error-stack-parser 2.1.4, es-errors 1.3.0, escalade 3.2.0, escape-html 1.0.3, escape-string-regexp 1.0.5, etag 1.8.1, event-target-shim 5.0.1, expo 58.1.5, expo-application 58.1.2, expo-asset 58.0.21, expo-audio 58.0.12, expo-background-task 58.0.16, expo-calendar 58.0.8, expo-camera 58.0.15, expo-clipboard 58.0.4, expo-constants 58.0.16, expo-crypto 58.0.9, expo-device 58.0.5, expo-document-picker 58.0.5, expo-file-system 58.0.18, expo-font 58.0.12, expo-glass-effect 58.0.6, expo-haptics 58.0.8, expo-image 58.0.19, expo-image-loader 58.0.3, expo-image-picker 58.0.10, expo-keep-awake 58.0.4, expo-linking 58.0.18, expo-local-authentication 58.0.3, expo-modules-autolinking 58.1.1, expo-modules-cli 0.5.0, expo-modules-core 58.2.4, expo-modules-jsi 58.0.24, expo-modules-macros 0.33.0, expo-network 58.0.6, expo-notifications 58.1.12, expo-router 58.1.2, expo-secure-store 58.0.4, expo-server 58.1.2, expo-share-intent 9.0.0, expo-sharing 58.0.25, expo-splash-screen 58.0.16, expo-sqlite 58.0.20, expo-status-bar 58.0.6, expo-system-ui 58.0.7, expo-task-manager 58.0.17, expo-web-browser 58.1.0, fb-watchman 2.0.4, fdir 6.5.0, fetch-nodeshim 0.4.12, fflate 0.8.4, finalhandler 1.1.2, flow-enums-runtime 0.0.6, flow-estree 0.327.0, flow-estree 0.336.0, flow-estree 0.340.0, flow-parser 0.327.0, flow-parser 0.336.0, flow-parser 0.340.0, fresh 0.5.2, function-bind 1.1.2, gensync 1.0.0-beta.2, has-flag 3.0.0, has-flag 4.0.0, hasown 2.0.4, hermes-compiler 260318099.0.5, http-errors 2.0.1, https-proxy-agent 7.0.6, ignore 5.3.2, invariant 2.2.4, is-core-module 2.19.0, is-docker 2.2.1, is-fullwidth-code-point 3.0.0, is-wsl 2.2.0, jest-get-type 29.6.3, jest-util 29.7.0, jest-validate 29.7.0, jest-worker 29.7.0, jimp-compact 0.16.1, js-tokens 4.0.0, js-yaml 4.3.3, jsesc 3.1.0, json5 2.2.3, kleur 3.0.3, lan-network 0.2.1, leven 3.1.0, llama.rn 0.13.0, lodash.debounce 4.0.8, lodash.throttle 4.1.1, log-symbols 2.2.0, loose-envify 1.4.0, memoize-one 5.2.1, merge-stream 2.0.0, metro 0.87.4, metro 0.88.2, metro-babel-transformer 0.87.4, metro-babel-transformer 0.88.2, metro-cache 0.87.4, metro-cache 0.88.2, metro-cache-key 0.87.4, metro-cache-key 0.88.2, metro-config 0.87.4, metro-config 0.88.2, metro-core 0.87.4, metro-core 0.88.2, metro-file-map 0.87.4, metro-file-map 0.88.2, metro-minify-terser 0.87.4, metro-minify-terser 0.88.2, metro-resolver 0.87.4, metro-resolver 0.88.2, metro-runtime 0.87.4, metro-runtime 0.88.2, metro-source-map 0.87.4, metro-source-map 0.88.2, metro-symbolicate 0.87.4, metro-symbolicate 0.88.2, metro-transform-plugins 0.87.4, metro-transform-plugins 0.88.2, metro-transform-worker 0.87.4, metro-transform-worker 0.88.2, mime 1.6.0, mime-db 1.52.0, mime-db 1.54.0, mime-types 2.1.35, mime-types 3.0.2, mimic-fn 1.2.0, ms 2.0.0, ms 2.1.3, multitars 1.0.6, nanoid 3.3.20, negotiator 0.6.5, negotiator 1.1.0, node-int64 0.4.0, node-releases 2.0.70, noxcturnal 0.2.3, nullthrows 1.1.1, ob1 0.87.4, ob1 0.88.2, on-finished 2.3.0, on-finished 2.4.2, on-headers 1.1.0, onetime 2.0.1, open 8.4.2, ora 3.4.0, parse-png 2.1.0, parseurl 1.3.3, path-key 3.1.1, path-parse 1.0.7, picomatch 2.3.2, picomatch 4.0.7, plist 3.1.1, pngjs 3.4.0, postcss 8.5.35, pretty-format 29.7.0, progress 2.0.3, promise 8.3.0, prompts 2.4.2, range-parser 1.2.1, react 19.3.0, react-devtools-core 6.1.5, react-dom 19.3.0, react-fast-compare 3.2.4, react-freeze 1.0.4, react-is 18.3.1, react-is 19.3.1, react-native 0.88.2, react-native-drawer-layout 4.2.14, react-native-gesture-handler 3.3.0, react-native-is-edge-to-edge 1.3.1, react-native-keyboard-controller 1.22.7, react-native-reanimated 4.7.1, react-native-safe-area-context 5.11.1, react-native-screens 4.31.0, react-native-svg 15.16.0, react-native-worklets 0.13.3, react-refresh 0.14.2, regenerate 1.5.0, regenerate-unicode-properties 10.3.0, regenerator-runtime 0.13.11, regexpu-core 6.6.0, regjsgen 0.9.0, require-directory 2.1.1, resolve 1.22.14, resolve-from 5.0.0, resolve-workspace-root 2.0.1, restore-cursor 2.0.0, safe-buffer 5.2.1, sandbox-cli-detector 0.2.0, scheduler 0.28.0, send 0.19.2, serialize-error 2.1.0, serve-static 1.16.3, server-only 0.0.1, sf-symbols-typescript 2.2.0, shebang-command 2.0.0, shebang-regex 3.0.0, shell-quote 1.12.0, simple-plist 1.3.1, sisteransi 1.0.5, slugify 1.6.9, source-map-support 0.5.21, stackframe 1.3.4, stacktrace-parser 0.1.11, standard-navigation 0.0.5, statuses 1.5.0, statuses 2.0.2, string-width 4.2.3, strip-ansi 5.2.0, strip-ansi 6.0.1, structured-headers 0.4.1, supports-color 5.5.0, supports-color 7.2.0, supports-color 8.1.1, supports-hyperlinks 2.3.0, supports-preserve-symlinks-flag 1.0.0, terminal-link 2.1.1, throat 5.0.0, tinyglobby 0.2.17, toidentifier 1.0.1, toqr 0.1.1, ua-parser-js 0.7.42, undici-types 6.21.0, unicode-canonical-property-names-ecmascript 2.0.1, unicode-match-property-ecmascript 2.0.0, unicode-match-property-value-ecmascript 2.2.1, unicode-property-aliases-ecmascript 2.2.0, unimodules-app-loader 58.0.2, unpipe 1.0.0, update-browserslist-db 1.4.0, use-latest-callback 0.2.6, utils-merge 1.0.1, vary 1.1.2, vlq 1.0.1, warn-once 0.1.1, wcwidth 1.0.1, whatwg-fetch 3.6.20, whatwg-url-minimum 0.2.0, whisper.rn 0.7.4, wrap-ansi 7.0.0, ws 7.5.16, ws 8.23.4, xml2js 0.6.0, xmlbuilder 11.0.1, xmlbuilder 15.1.1, yargs 17.7.3, zxing-wasm 3.1.9

**ISC** (24): @isaacs/ttlcache 1.4.1, @ungap/structured-clone 1.4.0, boolbase 1.0.0, cliui 8.0.1, electron-to-chromium 1.5.514, get-caller-file 2.0.5, hosted-git-info 7.0.2, inherits 2.0.4, isexe 2.0.0, lru-cache 10.4.3, lru-cache 5.1.1, lucide-react-native 1.96.0, npm-package-arg 11.0.3, picocolors 1.1.1, proc-log 4.2.0, semver 6.3.2, semver 7.8.6, setprototypeof 1.2.0, signal-exit 3.0.7, validate-npm-package-name 5.0.1, which 2.0.2, y18n 5.0.8, yallist 3.1.1, yargs-parser 21.1.1

**BSD-2-Clause** (9): css-select 5.2.2, css-what 6.2.2, domelementtype 2.3.0, domhandler 5.0.3, domutils 3.2.2, entities 4.5.0, nth-check 2.1.1, regjsparser 1.0.2, terser 5.51.4

**BSD-3-Clause** (5): @react-native/debugger-frontend 0.88.2, ieee754 1.2.1, source-map 0.5.7, source-map 0.6.1, source-map-js 1.3.0

**Apache-2.0** (5): baseline-browser-mapping 2.11.46, detect-libc 2.1.2, exponential-backoff 3.1.3, typescript 6.0.3, xcode 4.0.0

**BlueOak-1.0.0** (3): graceful-fs 4.2.12, minimatch 10.2.6, sax 2.0.0

**(MIT OR CC0-1.0)** (2): type-fest 0.21.3, type-fest 0.7.1

**Unlicense** (2): big-integer 1.6.52, stream-buffers 2.2.0

**MPL-2.0** (2): lightningcss 1.33.0, lightningcss-win32-x64-msvc 1.33.0

**MIT AND OFL-1.1** (1): @expo-google-fonts/hanken-grotesk 0.4.3

**Python-2.0** (1): argparse 2.0.1

**CC-BY-4.0** (1): caniuse-lite 1.0.30001835

**(MIT OR Apache-2.0)** (1): fb-dotslash 0.5.8

**0BSD** (1): jsc-safe-url 0.2.4

**CC0-1.0** (1): mdn-data 2.0.14

**(BSD-3-Clause OR GPL-2.0)** (1): node-forge 1.4.5


## Hub packages (Python)

95 packages.

**MIT** (33): alembic 1.20.1, annotated-doc 0.0.7, annotated-types 0.8.0, anyio 4.16.0, argon2-cffi 25.1.0, argon2-cffi-bindings 26.2.0, attrs 26.1.0, charset-normalizer 3.5.3, docling-core 2.110.0, docling-parse 7.29.1, docling-slim 2.159.2, fastapi 0.168.4, jsonref 1.1.0, jsonschema 4.26.0, jsonschema-specifications 2025.9.1, latex2mathml 3.81.1, Mako 1.4.3, marko 2.2.6, platformdirs 4.16.0, pydantic 2.14.4, pydantic-settings 2.16.4, pydantic_core 2.50.5, PyJWT 2.15.1, pywhispercpp 1.5.1, referencing 0.37.0, rpds-py 2026.9.1, rtree 1.4.1, soupsieve 4.1.6, SQLAlchemy 2.1.10, tabulate 0.10.0, typer 0.27.3, typing-inspection 0.4.5, urllib3 2.8.1

**MIT License** (18): beautifulsoup4 4.15.0, colorlog 6.12.0, et_xmlfile 2.0.0, filetype 1.2.0, h11 0.16.0, langcodes 3.5.2, markdown-it-py 4.4.0, mdurl 0.1.2, onnxruntime 1.32.0, openpyxl 3.1.5, pluggy 1.7.0, pyclipper 1.4.0, pylatexenc 2.11, python-docx 1.2.0, python-pptx 1.0.2, PyYAML 6.0.5, rich 15.0.0, six 1.17.0

**BSD-3-Clause** (15): av 19.1.0, click 8.5.1, httpcore 1.0.9, httpx 0.29.0, idna 3.22, lxml 6.2.1, MarkupSafe 3.0.4, pandas 3.1.2, protobuf 7.37.1, pycparser 3.12, python-dateutil 4.0.0, python-dotenv 1.2.4, shapely 2.2.0, starlette 1.11.2, uvicorn 0.58.0

**Apache-2.0** (6): asyncpg 0.32.0, doclang 0.11.0, opentelemetry-api 1.46.2, python-multipart 0.0.37, rapidocr 3.10.1, tzdata 2026.6

**BSD License** (3): colorama 0.4.6, omegaconf 2.4.0, scipy 1.18.1

**BSD-2-Clause** (2): Pygments 2.21.1, xlsxwriter 3.3.7

**Python Software Foundation License** (2): defusedxml 0.7.1, pywin32 312

**Apache Software License** (2): opencv-python-headless 5.1.0.95, requests 2.34.2

**Mozilla Public License 2.0 (MPL 2.0)** (1): certifi 2026.11.20

**MIT-0** (1): cffi 2.1.1

**Apache-2.0 OR BSD-3-Clause** (1): cryptography 51.0.1

**ISC** (1): dnspython 2.9.2

**The Unlicense (Unlicense)** (1): email-validator 2.4.0

**Apache 2.0** (1): flatbuffers 26.12.11

**MIT AND PSF-2.0** (1): greenlet 3.5.6

**BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0** (1): numpy 2.5.5

**Apache-2.0 OR BSD-2-Clause** (1): packaging 26.4

**MIT-CMU** (1): pillow 13.0.0

**BSD-3-Clause, Apache-2.0, dependency licenses** (1): pypdfium2 5.16.0

**ISC License (ISCL)** (1): shellingham 1.5.4

**MPL-2.0 AND MIT** (1): tqdm 4.70.2

**PSF-2.0** (1): typing_extensions 4.16.0
