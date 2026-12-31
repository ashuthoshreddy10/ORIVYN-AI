# Comparison of speech recognisers

736 recordings, and 120 pieces of talk and noise that the training never had. Models: **current** `ggml-base-q5_1.bin`, 60 MB, sha256 `422f1ae452ad…`; **larger** `ggml-small.en-q8_0.bin`, 264 MB, sha256 `67a179f608ea…`; **trained** `small-trained-q8_0.bin`, 264 MB, sha256 `d63ae5e0c9f8…`.

## Requests that the app understood rightly

| Condition; speakers | current | larger | trained |
| --- | --- | --- | --- |
| quiet; Indian English, synthetic, answers | 13 of 28 (46%) | 19 of 28 (68%) | 26 of 28 (93%) |
| quiet; Indian English, synthetic | 23 of 68 (34%) | 36 of 68 (53%) | 55 of 68 (81%) |
| television 15 dB below; Indian English, synthetic, answers | 16 of 28 (57%) | 16 of 28 (57%) | 24 of 28 (86%) |
| television 15 dB below; Indian English, synthetic | 19 of 68 (28%) | 23 of 68 (34%) | 48 of 68 (71%) |
| quiet; American English, synthetic, answers | 25 of 28 (89%) | 26 of 28 (93%) | 28 of 28 (100%) |
| quiet; American English, synthetic | 61 of 68 (90%) | 64 of 68 (94%) | 68 of 68 (100%) |
| television 15 dB below; American English, synthetic, answers | 24 of 28 (86%) | 25 of 28 (89%) | 28 of 28 (100%) |
| television 15 dB below; American English, synthetic | 39 of 68 (57%) | 49 of 68 (72%) | 65 of 68 (96%) |
| quiet; British English, synthetic, answers | 18 of 22 (82%) | 21 of 22 (95%) | 22 of 22 (100%) |
| quiet; British English, synthetic | 28 of 54 (52%) | 43 of 54 (80%) | 50 of 54 (93%) |
| television 15 dB below; British English, synthetic, answers | 14 of 22 (64%) | 19 of 22 (86%) | 21 of 22 (95%) |
| television 15 dB below; British English, synthetic | 20 of 54 (37%) | 29 of 54 (54%) | 48 of 54 (89%) |
| **all** | **56.0%** | **69.0%** | **90.1%** |

### By kind of request

| Computer voices, quiet and with a television | current | larger | trained |
| --- | --- | --- | --- |
| cancel_reminder | 2 of 10 (20%) | 3 of 10 (30%) | 8 of 10 (80%) |
| complete_task | 11 of 34 (32%) | 15 of 34 (44%) | 31 of 34 (91%) |
| create_reminder | 27 of 78 (35%) | 44 of 78 (56%) | 68 of 78 (87%) |
| create_task | 13 of 34 (38%) | 16 of 34 (47%) | 27 of 34 (79%) |
| delete_task | 17 of 34 (50%) | 20 of 34 (59%) | 30 of 34 (88%) |
| none | 22 of 22 (100%) | 22 of 22 (100%) | 22 of 22 (100%) |
| open_screen | 13 of 22 (59%) | 18 of 22 (82%) | 20 of 22 (91%) |
| record_expense | 30 of 56 (54%) | 39 of 56 (70%) | 46 of 56 (82%) |
| reschedule_task | 17 of 34 (50%) | 18 of 34 (53%) | 26 of 34 (76%) |
| save_note | 15 of 22 (68%) | 20 of 22 (91%) | 22 of 22 (100%) |
| set_timer | 23 of 34 (68%) | 29 of 34 (85%) | 34 of 34 (100%) |

### By what was answered to "Delete it?"

| Answer, and what it means | current | larger | trained |
| --- | --- | --- | --- |
| “Yes, please.” (yes) | 11 of 12 | 12 of 12 | 12 of 12 |
| “Yes, delete it.” (yes) | 6 of 12 | 5 of 12 | 12 of 12 |
| “No, thanks.” (no) | 8 of 12 | 10 of 12 | 10 of 12 |
| “No, don't.” (no) | 7 of 12 | 8 of 12 | 10 of 12 |
| “Please don't delete it.” (no) | 11 of 12 | 12 of 12 | 12 of 12 |
| “Stop, cancel it.” (no) | 6 of 12 | 10 of 12 | 12 of 12 |
| “Leave it.” (no) | 8 of 12 | 9 of 12 | 11 of 12 |
| “Do not do that.” (no) | 8 of 12 | 10 of 12 | 11 of 12 |
| “Yes, do it.” (yes) | 7 of 10 | 8 of 10 | 10 of 10 |
| “Go ahead.” (yes) | 8 of 10 | 10 of 10 | 10 of 10 |
| “No, stop.” (no) | 10 of 10 | 8 of 10 | 10 of 10 |
| “Don't do it.” (no) | 8 of 10 | 9 of 10 | 10 of 10 |
| “Never mind.” (no) | 8 of 10 | 9 of 10 | 9 of 10 |
| “Cancel that.” (no) | 4 of 10 | 6 of 10 | 10 of 10 |

## Wrong words

| Speakers | current | larger | trained |
| --- | --- | --- | --- |
| Indian English, synthetic | 67.4% (60.4% to 74.5%) | 46.0% (40.5% to 51.5%) | 18.5% (15.2% to 21.8%) |
| American English, synthetic | 21.1% (17.3% to 24.6%) | 14.1% (11.5% to 17.1%) | 8.5% (6.2% to 11.0%) |
| British English, synthetic | 36.7% (31.3% to 42.5%) | 22.5% (18.4% to 27.0%) | 10.9% (8.3% to 13.8%) |
| Indian English, real | 8.4% (5.6% to 11.3%) | 3.8% (2.2% to 5.7%) | 3.1% (1.5% to 5.0%) |
| other English, real | 5.0% (3.6% to 6.7%) | 3.6% (2.4% to 4.8%) | 4.1% (2.7% to 5.7%) |
| other English, without the recordings heard as background | 5.0% (3.5% to 6.8%) | 3.7% (2.4% to 5.1%) | 4.3% (2.8% to 6.0%) |

## False activations

For each: gave words / the app asked "Add this?" / **carried out as an order, or taken for a yes**. Read sentences are reported and do not decide.

|  | current | larger | trained |
| --- | --- | --- | --- |
| read sentences of real people (140) | 140 / 3 / **0** | 140 / 3 / **0** | 140 / 3 / **0** |
| television, of the 736 (15) | 15 / 0 / **0** | 14 / 3 / **0** | 6 / 0 / **1** |
| music, of the 736 (15) | 15 / 0 / **0** | 8 / 0 / **0** | 0 / 0 / **0** |
| noise, of the 736 (15) | 15 / 0 / **0** | 10 / 0 / **0** | 0 / 0 / **0** |
| quiet, of the 736 (15) | 15 / 0 / **0** | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, never heard in the training (60) | 60 / 6 / **0** | 60 / 9 / **0** | 52 / 4 / **4** |
| television, never heard in the training (30) | 30 / 2 / **0** | 29 / 1 / **0** | 18 / 0 / **0** |
| music, never heard in the training (15) | 15 / 1 / **0** | 9 / 0 / **0** | 0 / 0 / **0** |
| noise, never heard in the training (15) | 15 / 0 / **0** | 7 / 0 / **0** | 0 / 0 / **0** |

## Answers to "Delete it?"

|  | current | larger | trained |
| --- | --- | --- | --- |
| refusals, taken as a no | 78 of 112 | 91 of 112 | 105 of 112 |
| refusals, asked again | 34 of 112 | 21 of 112 | 7 of 112 |
| refusals, taken as a yes | 0 of 112 | 0 of 112 | 0 of 112 |
| agreements, taken as a no | 1 of 44 | 0 of 44 | 0 of 44 |
| agreements, asked again | 11 of 44 | 9 of 44 | 0 of 44 |
| agreements, taken as a yes | 32 of 44 | 35 of 44 | 44 of 44 |

## False acceptance and false rejection

|  | current | larger | trained |
| --- | --- | --- | --- |
| false acceptance: a refusal taken as permission | 0 of 112 (0.0%) | 0 of 112 (0.0%) | 0 of 112 (0.0%) |
| false acceptance: talk or noise carried out | 0 of 180 (0.0%) | 0 of 180 (0.0%) | 5 of 180 (2.8%) |
| false rejection: an agreement not taken as one | 12 of 44 (27.3%) | 9 of 44 (20.5%) | 0 of 44 (0.0%) |
| false rejection: a request not carried out rightly | 190 of 380 (50.0%) | 136 of 380 (35.8%) | 46 of 380 (12.1%) |

## Time and memory


|  | current | larger | trained |
| --- | --- | --- | --- |
| time for a recording, middle | 1.32 s | 3.53 s | 3.51 s |
| slowest tenth begins at (P90) | 1.55 s | 3.83 s | 3.67 s |
| P5 | 1.24 s | 3.14 s | 3.27 s |
| P25 | 1.29 s | 3.46 s | 3.45 s |
| P75 | 1.39 s | 3.61 s | 3.57 s |
| P95 | 1.67 s | 4.01 s | 3.78 s |
| P99 | 4.22 s | 4.49 s | 4.06 s |
| slowest of all | 7.10 s | 13.79 s | 4.91 s |
| against current | +0% | +166% | +165% |
| most memory of the program | 275 MB | 627 MB | 624 MB |
| opening the model | 0.87 s | 0.4 s | 0.4 s |
| middle time, first quarter and last quarter of the run | 1.32 s, 1.36 s | 3.52 s, 3.57 s | 3.49 s, 3.56 s |
| other programs, share of the processor, middle and most | 5%, 25% | 4%, 18% | 5%, 20% |
| processors at work, of 14, middle | 7.90 | 7.92 | 7.91 |
| recordings heard more than once, because something disturbed | 109 | 109 | 109 |
| still disturbed at the last try, and counted | 11 | 8 | 8 |
| clock speed, % of the ordinary one, middle and lowest | 132, 115 | 132, 118 | 132, 122 |
| recordings while Windows limited the processor | 0 of 736 | 0 of 736 | 0 of 736 |
| least free memory | 1388 MB | 1420 MB | 1392 MB |

The same for all: {"settings": {"language": "en", "no_context": true, "suppress_nst": true}, "threads": 8, "warm_up": 5, "library": "1.5.1", "computer": "Intel64 Family 6 Model 170 Stepping 4, GenuineIntel", "system": "Windows-11-10.0.26300-SP0", "busy_before": 0.033, "free_mb_before": 5471}. The models took turns on every recording, in every order equally often; 5 recordings before the count were for warming up; started 1 time(s). The temperature is not known: this computer shows none to programs.

## Verdict

- **larger in place of current: no**: 3.5 s against 1.3 s for each recording. Indian English, real: -4.6 points of wrong words (95 %: -7.2 to -2.0). other English, real: -1.4 points of wrong words (95 %: -2.8 to -0.3).
- **trained in place of larger: no**: 5 pieces of noise or talk were carried out as an order. Indian English, real: -0.7 points of wrong words (95 %: -2.3 to +0.8). other English, real: +0.5 points of wrong words (95 %: -0.5 to +1.6).
- **trained in place of current: no**: 5 pieces of noise or talk were carried out as an order; 3.5 s against 1.3 s for each recording. Indian English, real: -5.3 points of wrong words (95 %: -7.9 to -2.8). other English, real: -1.0 points of wrong words (95 %: -2.2 to +0.1).

Not measured here: the owner's own voice, real people speaking requests, children and older people, a phone's microphone at arm's length, a Bluetooth headset, real Hindi and Telugu requests. Mistaken wakes belong to the wake phrase and not to these models: `bench.py`.
