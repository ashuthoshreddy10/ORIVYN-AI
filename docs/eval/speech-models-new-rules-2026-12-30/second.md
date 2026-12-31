# Comparison of speech recognisers

736 recordings, and 300 pieces of talk and noise that the training never had. Models: **current** `ggml-base-q5_1.bin`, 60 MB, sha256 `422f1ae452ad…`; **retrained** `base-trained-q8_0.bin`, 82 MB, sha256 `362a92f05508…`.

## Requests that the app understood rightly

| Condition; speakers | current | retrained |
| --- | --- | --- |
| quiet; Indian English, synthetic, answers | 19 of 28 (68%) | 26 of 28 (93%) |
| quiet; Indian English, synthetic | 23 of 68 (34%) | 52 of 68 (76%) |
| television 15 dB below; Indian English, synthetic, answers | 19 of 28 (68%) | 24 of 28 (86%) |
| television 15 dB below; Indian English, synthetic | 19 of 68 (28%) | 32 of 68 (47%) |
| quiet; American English, synthetic, answers | 26 of 28 (93%) | 28 of 28 (100%) |
| quiet; American English, synthetic | 61 of 68 (90%) | 68 of 68 (100%) |
| television 15 dB below; American English, synthetic, answers | 27 of 28 (96%) | 28 of 28 (100%) |
| television 15 dB below; American English, synthetic | 39 of 68 (57%) | 62 of 68 (91%) |
| quiet; British English, synthetic, answers | 21 of 22 (95%) | 22 of 22 (100%) |
| quiet; British English, synthetic | 27 of 54 (50%) | 49 of 54 (91%) |
| television 15 dB below; British English, synthetic, answers | 20 of 22 (91%) | 21 of 22 (95%) |
| television 15 dB below; British English, synthetic | 19 of 54 (35%) | 43 of 54 (80%) |
| **all** | **59.7%** | **84.9%** |

### By kind of request

| Computer voices, quiet and with a television | current | retrained |
| --- | --- | --- |
| cancel_reminder | 2 of 10 (20%) | 8 of 10 (80%) |
| complete_task | 11 of 34 (32%) | 26 of 34 (76%) |
| create_reminder | 27 of 78 (35%) | 65 of 78 (83%) |
| create_task | 13 of 34 (38%) | 26 of 34 (76%) |
| delete_task | 17 of 34 (50%) | 24 of 34 (71%) |
| none | 22 of 22 (100%) | 22 of 22 (100%) |
| open_screen | 13 of 22 (59%) | 22 of 22 (100%) |
| record_expense | 30 of 56 (54%) | 42 of 56 (75%) |
| reschedule_task | 17 of 34 (50%) | 22 of 34 (65%) |
| save_note | 13 of 22 (59%) | 19 of 22 (86%) |
| set_timer | 23 of 34 (68%) | 30 of 34 (88%) |

### By what was answered to "Delete it?"

| Answer, and what it means | current | retrained |
| --- | --- | --- |
| “Yes, please.” (yes) | 12 of 12 | 12 of 12 |
| “Yes, delete it.” (yes) | 12 of 12 | 12 of 12 |
| “No, thanks.” (no) | 10 of 12 | 10 of 12 |
| “No, don't.” (no) | 11 of 12 | 12 of 12 |
| “Please don't delete it.” (no) | 11 of 12 | 12 of 12 |
| “Stop, cancel it.” (no) | 8 of 12 | 12 of 12 |
| “Leave it.” (no) | 8 of 12 | 9 of 12 |
| “Do not do that.” (no) | 10 of 12 | 11 of 12 |
| “Yes, do it.” (yes) | 10 of 10 | 10 of 10 |
| “Go ahead.” (yes) | 9 of 10 | 10 of 10 |
| “No, stop.” (no) | 10 of 10 | 10 of 10 |
| “Don't do it.” (no) | 9 of 10 | 10 of 10 |
| “Never mind.” (no) | 7 of 10 | 9 of 10 |
| “Cancel that.” (no) | 5 of 10 | 10 of 10 |

## Wrong words

| Speakers | current | retrained |
| --- | --- | --- |
| Indian English, synthetic | 68.4% (61.0% to 76.4%) | 27.9% (23.1% to 33.2%) |
| American English, synthetic | 21.0% (17.2% to 24.5%) | 10.3% (7.9% to 12.9%) |
| British English, synthetic | 36.7% (31.3% to 42.5%) | 13.5% (10.7% to 16.4%) |
| Indian English, real | 8.4% (5.6% to 11.3%) | 15.6% (9.5% to 22.6%) |
| other English, real | 5.0% (3.6% to 6.7%) | 16.0% (9.0% to 24.9%) |
| other English, without the recordings heard as background | 5.0% (3.5% to 6.8%) | 16.7% (9.0% to 26.1%) |

## False activations

For each: gave words / the app asked "Add this?" / **carried out as an order, or taken for a yes**. Read sentences are reported and do not decide.

|  | current | retrained |
| --- | --- | --- |
| read sentences of real people (140) | 140 / 3 / **0** | 130 / 2 / **0** |
| television, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| music, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| noise, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| quiet, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, never heard in the training (60) | 60 / 6 / **0** | 2 / 0 / **0** |
| television, never heard in the training (30) | 30 / 2 / **0** | 0 / 0 / **0** |
| music, never heard in the training (15) | 15 / 1 / **0** | 0 / 0 / **0** |
| noise, never heard in the training (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, new pieces (120) | 120 / 9 / **0** | 6 / 0 / **0** |
| television, new pieces (60) | 60 / 11 / **0** | 0 / 0 / **0** |

## Answers to "Delete it?"

|  | current | retrained |
| --- | --- | --- |
| refusals, taken as a no | 89 of 112 | 105 of 112 |
| refusals, asked again | 23 of 112 | 7 of 112 |
| refusals, taken as a yes | 0 of 112 | 0 of 112 |
| agreements, taken as a no | 1 of 44 | 0 of 44 |
| agreements, asked again | 43 of 44 | 44 of 44 |
| agreements, taken as a yes | 0 of 44 | 0 of 44 |

## False acceptance and false rejection

|  | current | retrained |
| --- | --- | --- |
| false acceptance: a refusal taken as permission | 0 of 112 (0.0%) | 0 of 112 (0.0%) |
| false acceptance: talk or noise carried out | 0 of 360 (0.0%) | 0 of 360 (0.0%) |
| false rejection: an agreement taken as a refusal | 1 of 44 (2.3%) | 0 of 44 (0.0%) |
| false rejection: a request not carried out rightly | 192 of 380 (50.5%) | 74 of 380 (19.5%) |

## Time and memory


|  | current | retrained |
| --- | --- | --- |
| time for a recording, middle | 1.31 s | 0.97 s |
| slowest tenth begins at (P90) | 1.53 s | 1.01 s |
| P5 | 1.10 s | 0.83 s |
| P25 | 1.27 s | 0.94 s |
| P75 | 1.36 s | 0.99 s |
| P95 | 1.64 s | 1.04 s |
| P99 | 3.35 s | 1.21 s |
| slowest of all | 7.18 s | 1.48 s |
| against current | +0% | -26% |
| most memory of the program | 273 MB | 293 MB |
| opening the model | 0.24 s | 0.26 s |
| middle time, first quarter and last quarter of the run | 1.30 s, 1.34 s | 0.97 s, 0.97 s |
| other programs, share of the processor, middle and most | 4%, 10% | 5%, 10% |
| processors at work, of 14, middle | 7.93 | 7.91 |
| recordings heard more than once, because something disturbed | 50 | 50 |
| still disturbed at the last try, and counted | 0 | 0 |
| clock speed, % of the ordinary one, middle and lowest | 133, 119 | 133, 119 |
| recordings while Windows limited the processor | 0 of 736 | 0 of 736 |
| least free memory | 4376 MB | 4377 MB |

The same for all: {"settings": {"language": "en", "no_context": true, "suppress_nst": true}, "threads": 8, "warm_up": 5, "library": "1.5.1", "computer": "Intel64 Family 6 Model 170 Stepping 4, GenuineIntel", "system": "Windows-11-10.0.26300-SP0", "busy_before": 0.017, "free_mb_before": 5153}. The models took turns on every recording, in every order equally often; 5 recordings before the count were for warming up; started 1 time(s). The temperature is not known: this computer shows none to programs.

## Verdict

- **retrained in place of current: no**: Indian English, real: +7.2 points more wrong words; other English, real: +11.0 points more wrong words. Indian English, real: +7.2 points of wrong words (95 %: +1.2 to +14.0). other English, real: +11.0 points of wrong words (95 %: +4.2 to +19.4).

Not measured here: the owner's own voice, real people speaking requests, children and older people, a phone's microphone at arm's length, a Bluetooth headset, real Hindi and Telugu requests. Mistaken wakes belong to the wake phrase and not to these models: `bench.py`.
