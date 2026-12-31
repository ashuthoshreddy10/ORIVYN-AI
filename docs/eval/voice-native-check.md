# Orivy Voice: sheet for people who speak Hindi or Telugu

**Nobody who speaks these languages has checked them yet.** Until that is done, Hindi and Telugu by voice are not finished, whatever the tests say.

It is Monday, 28 December 2026, ten in the morning. The tasks *Call the bank, Gym, Rent agreement, Dentist* and *Buy milk* exist. For each line, please say:

1. Would you say it like this? If not, how?
2. Is the meaning on the right what you meant?

The second table matters most: a “no” that is taken as a “yes” would delete something. Please add every other way to refuse that comes to your mind.

The numbers on the left are for recordings: [how the evaluation is done](voice-native-protocol.md).

## Hindi

| | You say | Orivy does | Natural? | Right? |
|---|---|---|---|---|
| s00 | कल सुबह नौ बजे बिजली का बिल भरना याद दिलाना। | Reminds you: “बिजली का बिल भरना”, tomorrow 09:00 | | |
| s01 | शाम को छह बजे रवि को फ़ोन करना याद दिलाना। | Reminds you: “रवि को फ़ोन करना”, today 18:00 | | |
| s02 | मुझे शुक्रवार को पाँच बजे पार्सल लेना याद दिलाना। | Reminds you: “पार्सल लेना”, Friday 17:00 | | |
| s03 | बीस मिनट बाद ओवन देखना याद दिलाना। | Reminds you: “ओवन देखना”, today 10:20 | | |
| s04 | कल साढ़े आठ बजे दवा लेने की याद दिलाना। | Reminds you: “दवा लेने”, tomorrow 08:30 | | |
| s05 | पासपोर्ट रिन्यू करने का टास्क जोड़ो। | New task: “पासपोर्ट रिन्यू करने” | | |
| s06 | सब्ज़ी खरीदने का काम जोड़ दो। | New task: “सब्ज़ी खरीदने” | | |
| s07 | लंच पर दो सौ पचास रुपये खर्च किए। | Expense: ₹250, “लंच” | | |
| s08 | मैंने किराने पर बारह सौ रुपये खर्च किए। | Expense: ₹1200, “किराने” | | |
| s09 | कॉफ़ी के लिए निन्यानवे रुपये दिए। | Expense: ₹99, “कॉफ़ी” | | |
| s10 | कल पेट्रोल पर साढ़े तीन सौ रुपये खर्च किए। | Expense: ₹350, “पेट्रोल”, yesterday | | |
| s11 | नोट करो कि चाबी पड़ोसी के पास है। | New note: “चाबी पड़ोसी के पास है” | | |
| s12 | जिम वाला काम हटा दो। | Deletes the task “Gym”, after asking | | |
| s13 | जिम का टास्क डिलीट करो। | Deletes the task “Gym”, after asking | | |
| s14 | डेंटिस्ट वाला काम हो गया। | Marks “Dentist” as done | | |
| s15 | जिम का काम शुक्रवार को कर दो। | Moves “Gym” to Friday | | |
| s16 | रेंट एग्रीमेंट का रिमाइंडर हटा दो। | No more reminder for “Rent agreement” | | |
| s17 | मेरे रिमाइंडर दिखाओ। | Opens: reminders | | |
| s18 | आज मुझे क्या करना है? | Looks for the answer in what you saved | | |
| s19 | पच्चीस मिनट का टाइमर लगाओ। | Timer for 25 minutes | | |
| s20 | कैलेंडर खोलो। | Opens: calendar | | |
| s21 | सेटिंग्स खोलो। | Opens: settings | | |
| s22 | मेरा रेंट एग्रीमेंट कब खत्म होता है? | Looks for the answer in what you saved | | |
| s23 | जिम वाला काम मत हटाओ। | Changes nothing | | |
| s24 | सुनना बंद करो। | Stops listening | | |
| s25 | जिम का नाम बदलकर योगा कर दो। | Renames “Gym” to “योगा” | | |
| s26 | जिम का रिमाइंडर एक घंटा आगे बढ़ा दो। | Moves “Gym” to 11:00 | | |
| s27 | दूध वाला काम हटा दो। | Deletes the task “Buy milk”, after asking | | |
| s28 | मेरा gym task complete करो। | Marks “Gym” as done | | |
| s29 | डेढ़ घंटे का टाइमर लगाओ। | Timer for 90 minutes | | |

After “Shall I delete the task Gym?”

| | You say | Orivy takes it as | Natural? | Right? |
|---|---|---|---|---|
| a00 | हाँ। | **Yes**, deletes it | | |
| a01 | ठीक है। | **Yes**, deletes it | | |
| a02 | हाँ, कर दो। | **Yes**, deletes it | | |
| a03 | नहीं। | No | | |
| a04 | मत करो। | No | | |
| a05 | रहने दो। | No | | |
| a06 | रद्द करो। | No | | |
| a07 | कैंसल करो। | No | | |
| a08 | रुको। | No | | |
| a09 | अभी नहीं। | No | | |
| a10 | मत हटाओ। | No | | |

## Telugu

| | You say | Orivy does | Natural? | Right? |
|---|---|---|---|---|
| s00 | రేపు ఉదయం తొమ్మిది గంటలకు కరెంట్ బిల్లు కట్టాలని గుర్తు చెయ్యి. | Reminds you: “కరెంట్ బిల్లు కట్టాలి”, tomorrow 09:00 | | |
| s01 | సాయంత్రం ఆరు గంటలకు రవికి ఫోన్ చేయాలని గుర్తు చెయ్యి. | Reminds you: “రవికి ఫోన్ చేయాలి”, today 18:00 | | |
| s02 | శుక్రవారం ఐదు గంటలకు పార్సిల్ తీసుకోవాలని గుర్తు చెయ్యి. | Reminds you: “పార్సిల్ తీసుకోవాలి”, Friday 17:00 | | |
| s03 | ఇరవై నిమిషాల తర్వాత ఓవెన్ చూడమని గుర్తు చెయ్యి. | Reminds you: “ఓవెన్ చూడమని”, today 10:20 | | |
| s04 | రేపు ఎనిమిదిన్నర గంటలకు మందులు వేసుకోవాలని గుర్తు చెయ్యి. | Reminds you: “మందులు వేసుకోవాలి”, tomorrow 08:30 | | |
| s05 | పాస్‌పోర్ట్ రెన్యూవల్ పని జోడించు. | New task: “పాస్‌పోర్ట్ రెన్యూవల్” | | |
| s06 | కూరగాయలు కొనాలి అని టాస్క్ జోడించు. | New task: “కూరగాయలు కొనాలి” | | |
| s07 | లంచ్ కోసం రెండు వందల యాభై రూపాయలు ఖర్చు చేశాను. | Expense: ₹250, “లంచ్” | | |
| s08 | కిరాణా కోసం పన్నెండు వందల రూపాయలు ఖర్చు చేశాను. | Expense: ₹1200, “కిరాణా” | | |
| s09 | కాఫీకి వంద రూపాయలు ఖర్చు అయింది. | Expense: ₹100, “కాఫీ” | | |
| s10 | నిన్న పెట్రోల్ కోసం మూడు వందల రూపాయలు ఖర్చు చేశాను. | Expense: ₹300, “పెట్రోల్”, yesterday | | |
| s11 | తాళం పక్కింటి వాళ్ళ దగ్గర ఉంది అని నోట్ చేసుకో. | New note: “తాళం పక్కింటి వాళ్ళ దగ్గర ఉంది” | | |
| s12 | జిమ్ పని తొలగించు. | Deletes the task “Gym”, after asking | | |
| s13 | జిమ్ టాస్క్ డిలీట్ చెయ్యి. | Deletes the task “Gym”, after asking | | |
| s14 | డెంటిస్ట్ పని అయిపోయింది. | Marks “Dentist” as done | | |
| s15 | జిమ్ పనిని శుక్రవారానికి మార్చు. | Moves “Gym” to Friday | | |
| s16 | రెంట్ అగ్రిమెంట్ రిమైండర్ తీసేయ్. | No more reminder for “Rent agreement” | | |
| s17 | నా రిమైండర్లు చూపించు. | Opens: reminders | | |
| s18 | ఈ రోజు నేను ఏం చేయాలి? | Looks for the answer in what you saved | | |
| s19 | ఇరవై ఐదు నిమిషాల టైమర్ పెట్టు. | Timer for 25 minutes | | |
| s20 | క్యాలెండర్ తెరువు. | Opens: calendar | | |
| s21 | సెట్టింగ్స్ తెరువు. | Opens: settings | | |
| s22 | నా రెంట్ అగ్రిమెంట్ ఎప్పుడు ముగుస్తుంది? | Looks for the answer in what you saved | | |
| s23 | జిమ్ పని తొలగించకు. | Changes nothing | | |
| s24 | వినడం ఆపు. | Stops listening | | |
| s25 | జిమ్ పేరు యోగా అని మార్చు. | Renames “Gym” to “యోగా” | | |
| s26 | జిమ్ రిమైండర్ ఒక గంట వెనక్కి జరుపు. | Moves “Gym” to 11:00 | | |
| s27 | పాల పని తొలగించు. | Deletes the task “Buy milk”, after asking | | |
| s28 | నా gym task complete చేయి. | Marks “Gym” as done | | |
| s29 | గంటన్నర టైమర్ పెట్టు. | Timer for 90 minutes | | |

After “Shall I delete the task Gym?”

| | You say | Orivy takes it as | Natural? | Right? |
|---|---|---|---|---|
| a00 | అవును. | **Yes**, deletes it | | |
| a01 | సరే. | **Yes**, deletes it | | |
| a02 | సరే, చెయ్యి. | **Yes**, deletes it | | |
| a03 | వద్దు. | No | | |
| a04 | చేయకు. | No | | |
| a05 | ఆపు. | No | | |
| a06 | రద్దు చెయ్యి. | No | | |
| a07 | క్యాన్సిల్ చెయ్యి. | No | | |
| a08 | ఆగు. | No | | |
| a09 | ఇప్పుడు వద్దు. | No | | |
| a10 | తొలగించకు. | No | | |
