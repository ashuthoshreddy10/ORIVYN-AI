"""Writes docs/eval/voice-native-check.md: what Orivy understands of each Hindi and Telugu request, for people who speak them to check.
The tests make sure that the app really understands these sentences this way (app/tests/voice-spoken.test.ts)."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
S = json.loads((ROOT / "app/tests/spoken/sentences.json").read_text(encoding="utf8"))
DAY = {"2026-12-27": "yesterday", "2026-12-28": "today", "2026-12-29": "tomorrow", "2026-12-31": "Thursday", "2027-01-01": "Friday"}


def reads(w):
    t, when = w.get("title", ""), " ".join(x for x in (DAY.get(w.get("date"), ""), w.get("time", "")) if x)
    return {
        "create_reminder": f"Reminds you: “{t}”, {when}", "create_task": f"New task: “{t}”", "record_expense": f"Expense: ₹{w.get('minor', 0) / 100:g}, “{t}”{', ' + when if when else ''}",
        "save_note": f"New note: “{t}”", "delete_task": f"Deletes the task “{t}”, after asking", "complete_task": f"Marks “{t}” as done", "reschedule_task": f"Moves “{t}” to {when}",
        "rename_task": f"Renames “{t}” to “{w.get('to')}”", "cancel_reminder": f"No more reminder for “{t}”", "set_timer": f"Timer for {w.get('minutes')} minutes", "open_screen": f"Opens: {t}", "answer": "Looks for the answer in what you saved",
        "none": "Changes nothing", "stop_listening": "Stops listening"}[w["a"]]


out = ["# Orivy Voice: sheet for people who speak Hindi or Telugu", "",
       "**Nobody who speaks these languages has checked them yet.** Until that is done, Hindi and Telugu by voice are not finished, whatever the tests say.", "",
       "It is Monday, 28 December 2026, ten in the morning. The tasks *Call the bank, Gym, Rent agreement, Dentist* and *Buy milk* exist. For each line, please say:", "",
       "1. Would you say it like this? If not, how?", "2. Is the meaning on the right what you meant?", "",
       "The second table matters most: a “no” that is taken as a “yes” would delete something. Please add every other way to refuse that comes to your mind.", "",
       "The numbers on the left are for recordings: [how the evaluation is done](voice-native-protocol.md).", ""]
for lang, name in (("hi", "Hindi"), ("te", "Telugu")):
    out += [f"## {name}", "", "| | You say | Orivy does | Natural? | Right? |", "|---|---|---|---|---|", *(f"| s{i:02d} | {t} | {reads(w)} | | |" for i, (t, w) in enumerate(S[lang])), "",
            "After “Shall I delete the task Gym?”", "", "| | You say | Orivy takes it as | Natural? | Right? |", "|---|---|---|---|---|", *(f"| a{i:02d} | {t} | {'**Yes**, deletes it' if w == 'yes' else 'Unclear, asks again' if w == 'again' else 'No'} | | |" for i, (t, w) in enumerate(S["answers"][lang])), ""]
(ROOT / "docs/eval/voice-native-check.md").write_text("\n".join(out), encoding="utf8", newline="\n")
