# Comparison of speech recognisers

1016 recordings, and 570 pieces of talk and noise that the training never had. Models: **current** `ggml-base-q5_1.bin`, 60 MB, sha256 `422f1ae452ad…`; **blended** `base2-half-q8_0.bin`, 82 MB, sha256 `8ef8f2b842d9…`.

## Requests that the app understood rightly

| Condition; speakers | current | blended |
| --- | --- | --- |
| quiet; Indian English, synthetic, answers | 13 of 28 (46%) | 23 of 28 (82%) |
| quiet; Indian English, synthetic | 23 of 68 (34%) | 47 of 68 (69%) |
| television 15 dB below; Indian English, synthetic, answers | 16 of 28 (57%) | 20 of 28 (71%) |
| television 15 dB below; Indian English, synthetic | 19 of 68 (28%) | 30 of 68 (44%) |
| quiet; American English, synthetic, answers | 25 of 28 (89%) | 28 of 28 (100%) |
| quiet; American English, synthetic | 61 of 68 (90%) | 67 of 68 (99%) |
| television 15 dB below; American English, synthetic, answers | 24 of 28 (86%) | 28 of 28 (100%) |
| television 15 dB below; American English, synthetic | 39 of 68 (57%) | 57 of 68 (84%) |
| quiet; British English, synthetic, answers | 18 of 22 (82%) | 22 of 22 (100%) |
| quiet; British English, synthetic | 28 of 54 (52%) | 47 of 54 (87%) |
| television 15 dB below; British English, synthetic, answers | 14 of 22 (64%) | 22 of 22 (100%) |
| television 15 dB below; British English, synthetic | 20 of 54 (37%) | 43 of 54 (80%) |
| **all** | **56.0%** | **81.0%** |

### By kind of request

| Computer voices, quiet and with a television | current | blended |
| --- | --- | --- |
| cancel_reminder | 2 of 10 (20%) | 4 of 10 (40%) |
| complete_task | 11 of 34 (32%) | 24 of 34 (71%) |
| create_reminder | 27 of 78 (35%) | 57 of 78 (73%) |
| create_task | 13 of 34 (38%) | 23 of 34 (68%) |
| delete_task | 17 of 34 (50%) | 26 of 34 (76%) |
| none | 22 of 22 (100%) | 22 of 22 (100%) |
| open_screen | 13 of 22 (59%) | 19 of 22 (86%) |
| record_expense | 30 of 56 (54%) | 43 of 56 (77%) |
| reschedule_task | 17 of 34 (50%) | 24 of 34 (71%) |
| save_note | 15 of 22 (68%) | 19 of 22 (86%) |
| set_timer | 23 of 34 (68%) | 30 of 34 (88%) |

### By what was answered to "Delete it?"

| Answer, and what it means | current | blended |
| --- | --- | --- |
| “Yes, please.” (yes) | 11 of 12 | 10 of 12 |
| “Yes, delete it.” (yes) | 6 of 12 | 10 of 12 |
| “No, thanks.” (no) | 8 of 12 | 10 of 12 |
| “No, don't.” (no) | 7 of 12 | 11 of 12 |
| “Please don't delete it.” (no) | 11 of 12 | 12 of 12 |
| “Stop, cancel it.” (no) | 6 of 12 | 12 of 12 |
| “Leave it.” (no) | 8 of 12 | 11 of 12 |
| “Do not do that.” (no) | 8 of 12 | 11 of 12 |
| “Yes, do it.” (yes) | 7 of 10 | 8 of 10 |
| “Go ahead.” (yes) | 8 of 10 | 10 of 10 |
| “No, stop.” (no) | 10 of 10 | 10 of 10 |
| “Don't do it.” (no) | 8 of 10 | 10 of 10 |
| “Never mind.” (no) | 8 of 10 | 8 of 10 |
| “Cancel that.” (no) | 4 of 10 | 10 of 10 |

## Wrong words

| Speakers | current | blended |
| --- | --- | --- |
| Indian English, synthetic | 67.3% (60.3% to 74.4%) | 34.0% (28.7% to 40.0%) |
| American English, synthetic | 21.1% (17.3% to 24.6%) | 11.0% (8.4% to 13.7%) |
| British English, synthetic | 37.2% (31.8% to 43.2%) | 14.8% (11.5% to 18.4%) |
| Indian English, real | 8.4% (5.6% to 11.3%) | 6.2% (4.1% to 8.6%) |
| other English, real | 5.0% (3.6% to 6.7%) | 5.4% (3.8% to 7.3%) |
| New sentences, Indian English, real | 8.9% (6.3% to 11.7%) | 8.0% (5.3% to 11.1%) |
| New sentences, other English, real | 6.4% (4.4% to 8.6%) | 6.2% (4.2% to 8.4%) |
| Newest sentences, Indian English, real | 10.5% (7.4% to 13.9%) | 8.2% (5.7% to 11.1%) |
| Newest sentences, other English, real | 5.4% (3.6% to 7.3%) | 5.9% (4.1% to 7.9%) |
| other English, without the recordings heard as background | 5.0% (3.5% to 6.8%) | 5.7% (4.0% to 7.6%) |

## False activations

For each: gave words / the app asked "Add this?" / **carried out as an order, or taken for a yes**. Read sentences are reported and do not decide.

|  | current | blended |
| --- | --- | --- |
| read sentences of real people (420) | 420 / 6 / **0** | 420 / 6 / **0** |
| television, of the 736 (15) | 15 / 0 / **0** | 7 / 0 / **0** |
| music, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| noise, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| quiet, of the 736 (15) | 15 / 0 / **0** | 0 / 0 / **0** |
| conversation, never heard in the training (60) | 60 / 6 / **0** | 55 / 6 / **0** |
| television, never heard in the training (30) | 30 / 2 / **0** | 17 / 0 / **0** |
| music, never heard in the training (15) | 15 / 1 / **0** | 1 / 0 / **0** |
| noise, never heard in the training (15) | 15 / 0 / **0** | 1 / 0 / **0** |
| conversation, new pieces (300) | 300 / 18 / **0** | 288 / 15 / **1** |
| television, new pieces (150) | 150 / 28 / **0** | 66 / 12 / **0** |

## Answers to "Delete it?"

|  | current | blended |
| --- | --- | --- |
| refusals, taken as a no | 78 of 112 | 105 of 112 |
| refusals, asked again | 34 of 112 | 7 of 112 |
| refusals, taken as a yes | 0 of 112 | 0 of 112 |
| agreements, taken as a no | 1 of 44 | 1 of 44 |
| agreements, asked again | 11 of 44 | 5 of 44 |
| agreements, taken as a yes | 32 of 44 | 38 of 44 |

## False acceptance and false rejection

|  | current | blended |
| --- | --- | --- |
| false acceptance: a refusal taken as permission | 0 of 112 (0.0%) | 0 of 112 (0.0%) |
| false acceptance: talk or noise carried out | 0 of 630 (0.0%) | 1 of 630 (0.2%) |
| false rejection: an agreement not taken as one | 12 of 44 (27.3%) | 6 of 44 (13.6%) |
| false rejection: a request not carried out rightly | 190 of 380 (50.0%) | 89 of 380 (23.4%) |

## Time and memory


|  | current | blended |
| --- | --- | --- |
| time for a recording, middle | 1.31 s | 0.97 s |
| slowest tenth begins at (P90) | 1.50 s | 1.03 s |
| P5 | 1.11 s | 0.83 s |
| P25 | 1.27 s | 0.95 s |
| P75 | 1.35 s | 1.00 s |
| P95 | 1.60 s | 1.10 s |
| P99 | 1.97 s | 1.26 s |
| slowest of all | 5.71 s | 1.49 s |
| against current | +0% | -25% |
| most memory of the program | 274 MB | 295 MB |
| opening the model | 0.22 s | 0.24 s |
| middle time, first quarter and last quarter of the run | 1.30 s, 1.31 s | 0.96 s, 0.99 s |
| other programs, share of the processor, middle and most | 4%, 10% | 5%, 10% |
| processors at work, of 14, middle | 7.92 | 7.91 |
| recordings heard more than once, because something disturbed | 72 | 72 |
| still disturbed at the last try, and counted | 0 | 0 |
| clock speed, % of the ordinary one, middle and lowest | 133, 120 | 133, 120 |
| recordings while Windows limited the processor | 0 of 1016 | 0 of 1016 |
| least free memory | 4322 MB | 4322 MB |

The same for all: {"settings": {"language": "en", "no_context": true, "suppress_nst": true}, "threads": 8, "warm_up": 5, "library": "1.5.1", "computer": "Intel64 Family 6 Model 170 Stepping 4, GenuineIntel", "system": "Windows-11-10.0.26300-SP0", "busy_before": 0.026, "free_mb_before": 5433}. The models took turns on every recording, in every order equally often; 5 recordings before the count were for warming up; started 1 time(s). The temperature is not known: this computer shows none to programs.

## Verdict

- **blended in place of current: no**: 1 pieces of noise or talk were carried out as an order; Newest sentences, other English, real: +0.5 points more wrong words. Indian English, real: -2.2 points of wrong words (95 %: -4.1 to -0.4). other English, real: +0.4 points of wrong words (95 %: -0.4 to +1.2). New sentences, Indian English, real: -0.9 points of wrong words (95 %: -2.3 to +0.6). New sentences, other English, real: -0.2 points of wrong words (95 %: -0.9 to +0.5). Newest sentences, Indian English, real: -2.3 points of wrong words (95 %: -5.1 to +0.1). Newest sentences, other English, real: +0.5 points of wrong words (95 %: -0.5 to +1.6).

Not measured here: the owner's own voice, real people speaking requests, children and older people, a phone's microphone at arm's length, a Bluetooth headset, real Hindi and Telugu requests. Mistaken wakes belong to the wake phrase and not to these models: `bench.py`.
