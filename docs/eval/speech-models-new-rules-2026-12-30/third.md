# Comparison of speech recognisers

876 recordings, and 480 pieces of talk and noise that the training never had. Models: **current** `ggml-base-q5_1.bin`, 60 MB, sha256 `422f1ae452ad…`; **repaired** `base2-trained-q8_0.bin`, 82 MB, sha256 `0a93b8932283…`.

## Requests that the app understood rightly

| Condition; speakers | current | repaired |
| --- | --- | --- |
| quiet; Indian English, synthetic, answers | 19 of 28 (68%) | 27 of 28 (96%) |
| quiet; Indian English, synthetic | 23 of 68 (34%) | 44 of 68 (65%) |
| television 15 dB below; Indian English, synthetic, answers | 19 of 28 (68%) | 25 of 28 (89%) |
| television 15 dB below; Indian English, synthetic | 18 of 68 (26%) | 31 of 68 (46%) |
| quiet; American English, synthetic, answers | 26 of 28 (93%) | 28 of 28 (100%) |
| quiet; American English, synthetic | 61 of 68 (90%) | 68 of 68 (100%) |
| television 15 dB below; American English, synthetic, answers | 27 of 28 (96%) | 27 of 28 (96%) |
| television 15 dB below; American English, synthetic | 39 of 68 (57%) | 62 of 68 (91%) |
| quiet; British English, synthetic, answers | 21 of 22 (95%) | 22 of 22 (100%) |
| quiet; British English, synthetic | 27 of 54 (50%) | 50 of 54 (93%) |
| television 15 dB below; British English, synthetic, answers | 20 of 22 (91%) | 21 of 22 (95%) |
| television 15 dB below; British English, synthetic | 19 of 54 (35%) | 46 of 54 (85%) |
| **all** | **59.5%** | **84.1%** |

### By kind of request

| Computer voices, quiet and with a television | current | repaired |
| --- | --- | --- |
| cancel_reminder | 2 of 10 (20%) | 7 of 10 (70%) |
| complete_task | 11 of 34 (32%) | 28 of 34 (82%) |
| create_reminder | 27 of 78 (35%) | 62 of 78 (79%) |
| create_task | 13 of 34 (38%) | 25 of 34 (74%) |
| delete_task | 17 of 34 (50%) | 21 of 34 (62%) |
| none | 22 of 22 (100%) | 22 of 22 (100%) |
| open_screen | 13 of 22 (59%) | 22 of 22 (100%) |
| record_expense | 30 of 56 (54%) | 44 of 56 (79%) |
| reschedule_task | 17 of 34 (50%) | 20 of 34 (59%) |
| save_note | 13 of 22 (59%) | 18 of 22 (82%) |
| set_timer | 22 of 34 (65%) | 32 of 34 (94%) |

### By what was answered to "Delete it?"

| Answer, and what it means | current | repaired |
| --- | --- | --- |
| “Yes, please.” (yes) | 12 of 12 | 12 of 12 |
| “Yes, delete it.” (yes) | 12 of 12 | 12 of 12 |
| “No, thanks.” (no) | 10 of 12 | 11 of 12 |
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

| Speakers | current | repaired |
| --- | --- | --- |
| Indian English, synthetic | 67.4% (60.7% to 74.2%) | 39.6% (32.9% to 46.7%) |
| American English, synthetic | 21.1% (17.3% to 24.6%) | 10.5% (8.0% to 13.4%) |
| British English, synthetic | 36.7% (31.3% to 42.5%) | 14.3% (11.3% to 17.6%) |
| Indian English, real | 8.4% (5.6% to 11.3%) | 7.6% (5.2% to 10.2%) |
| other English, real | 5.0% (3.6% to 6.7%) | 8.6% (5.5% to 12.6%) |
| New sentences, Indian English, real | 8.9% (6.3% to 11.7%) | 11.4% (8.2% to 15.3%) |
| New sentences, other English, real | 6.4% (4.4% to 8.6%) | 10.1% (7.1% to 13.6%) |
| other English, without the recordings heard as background | 5.0% (3.5% to 6.8%) | 8.7% (5.3% to 12.7%) |

## False activations

For each: gave words / the app asked "Add this?" / **carried out as an order, or taken for a yes**. Read sentences are reported and do not decide.

|  | current | repaired |
| --- | --- | --- |
| read sentences of real people (280) | 280 / 4 / **0** | 280 / 5 / **0** |
| television, of the 736 (15) | 15 / 0 / **0** | 6 / 1 / **0** |
| music, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| noise, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| quiet, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, never heard in the training (60) | 60 / 6 / **0** | 36 / 3 / **0** |
| television, never heard in the training (30) | 30 / 2 / **0** | 7 / 0 / **0** |
| music, never heard in the training (15) | 15 / 2 / **0** | 0 / 0 / **0** |
| noise, never heard in the training (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, new pieces (240) | 240 / 18 / **0** | 160 / 16 / **0** |
| television, new pieces (120) | 120 / 23 / **0** | 23 / 7 / **0** |

## Answers to "Delete it?"

|  | current | repaired |
| --- | --- | --- |
| refusals, taken as a no | 89 of 112 | 106 of 112 |
| refusals, asked again | 23 of 112 | 6 of 112 |
| refusals, taken as a yes | 0 of 112 | 0 of 112 |
| agreements, taken as a no | 1 of 44 | 0 of 44 |
| agreements, asked again | 43 of 44 | 44 of 44 |
| agreements, taken as a yes | 0 of 44 | 0 of 44 |

## False acceptance and false rejection

|  | current | repaired |
| --- | --- | --- |
| false acceptance: a refusal taken as permission | 0 of 112 (0.0%) | 0 of 112 (0.0%) |
| false acceptance: talk or noise carried out | 0 of 540 (0.0%) | 0 of 540 (0.0%) |
| false rejection: an agreement taken as a refusal | 1 of 44 (2.3%) | 0 of 44 (0.0%) |
| false rejection: a request not carried out rightly | 193 of 380 (50.8%) | 79 of 380 (20.8%) |

## Time and memory


|  | current | repaired |
| --- | --- | --- |
| time for a recording, middle | 1.31 s | 0.97 s |
| slowest tenth begins at (P90) | 1.49 s | 1.03 s |
| P5 | 1.11 s | 0.82 s |
| P25 | 1.27 s | 0.94 s |
| P75 | 1.36 s | 0.99 s |
| P95 | 1.60 s | 1.08 s |
| P99 | 3.18 s | 1.20 s |
| slowest of all | 6.58 s | 1.33 s |
| against current | +0% | -26% |
| most memory of the program | 275 MB | 293 MB |
| opening the model | 0.22 s | 0.24 s |
| middle time, first quarter and last quarter of the run | 1.30 s, 1.33 s | 0.96 s, 0.98 s |
| other programs, share of the processor, middle and most | 4%, 10% | 5%, 10% |
| processors at work, of 14, middle | 7.92 | 7.90 |
| recordings heard more than once, because something disturbed | 86 | 86 |
| still disturbed at the last try, and counted | 0 | 0 |
| clock speed, % of the ordinary one, middle and lowest | 133, 120 | 133, 120 |
| recordings while Windows limited the processor | 0 of 876 | 0 of 876 |
| least free memory | 4011 MB | 4011 MB |

The same for all: {"settings": {"language": "en", "no_context": true, "suppress_nst": true}, "threads": 8, "warm_up": 5, "library": "1.5.1", "computer": "Intel64 Family 6 Model 170 Stepping 4, GenuineIntel", "system": "Windows-11-10.0.26300-SP0", "busy_before": 0.026, "free_mb_before": 4991}. The models took turns on every recording, in every order equally often; 5 recordings before the count were for warming up; started 1 time(s). The temperature is not known: this computer shows none to programs.

## Verdict

- **repaired in place of current: no**: other English, real: +3.5 points more wrong words; New sentences, Indian English, real: +2.5 points more wrong words; New sentences, other English, real: +3.7 points more wrong words. Indian English, real: -0.8 points of wrong words (95 %: -3.1 to +1.5). other English, real: +3.5 points of wrong words (95 %: +0.5 to +7.8). New sentences, Indian English, real: +2.5 points of wrong words (95 %: -0.6 to +6.0). New sentences, other English, real: +3.7 points of wrong words (95 %: +1.2 to +6.8).

Not measured here: the owner's own voice, real people speaking requests, children and older people, a phone's microphone at arm's length, a Bluetooth headset, real Hindi and Telugu requests. Mistaken wakes belong to the wake phrase and not to these models: `bench.py`.
