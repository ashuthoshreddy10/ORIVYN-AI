/**
 * Words often said to the app in Hindi, for Whisper on the phone: it then writes them down right more often. The hub has the same in orivyn/parse.py.
 * Only words, never a sentence: from whole sentences it made up requests that nobody had said (3 of 394 recordings). And no word for deleting:
 * with one, "don't delete the gym task" came out as "delete the gym task". English and Telugu gained nothing and have no hint.
 */
export const HINT: Partial<Record<string, string>> = {
  hi: 'याद दिलाना, रिमाइंडर, टास्क, नोट, टाइमर, मिनट, सुबह, शाम, रुपये, खर्च।',
};
