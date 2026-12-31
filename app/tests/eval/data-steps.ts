/** Invented notes, and questions that need two of them. `none` marks questions where neither half is saved. Written before the feature was tried. */
export const STEP_NOTES = [
  { title: 'Plumber', text: 'Bright Pipes quoted 480 euros for moving the kitchen sink. They can start on 12 January.' },
  { title: 'Plumber 2', text: 'Aqua Nord wants 430 euros for the kitchen sink but is only free from 2 February.' },
  { title: 'Piano lessons', text: 'Ms Lindqvist teaches piano on Tuesdays at 16:00. A lesson costs 28 euros.' },
  { title: 'Swimming course', text: "The children's swimming course is on Thursdays at 15:30 and costs 95 euros for ten weeks." },
  { title: 'Flat in Weber Street', text: 'The flat in Weber Street has 74 square metres and the rent is 1,150 euros. No lift.' },
  { title: 'Flat at the canal', text: 'The canal flat is 68 square metres, rent 1,040 euros, third floor with a lift.' },
  { title: 'Call with Jonas', text: 'Jonas moved to Porto in October. He works for a shipping company now.' },
  { title: 'Call with Mira', text: 'Mira is expecting her second child in April. She still lives in Graz.' },
  { title: 'Boiler', text: 'The boiler was serviced on 3 November by Mr Osei. Next service in two years.' },
  { title: 'Chimney', text: 'The chimney sweep came on 9 September and found nothing wrong.' },
];
export const STEP_QUESTIONS: { q: string; expect: string[]; all?: boolean; none?: boolean }[] = [
  { q: 'Compare the quotes of Bright Pipes and Aqua Nord for the sink', expect: ['480', '430'], all: true },
  { q: 'Which plumber can start earlier, Bright Pipes or Aqua Nord?', expect: ['Bright Pipes'], all: true },
  { q: 'When are the piano lessons and when is the swimming course?', expect: ['Tuesday', 'Thursday'], all: true },
  { q: 'What is the difference between the rent in Weber Street and at the canal?', expect: ['1,150', '1,040'], all: true },
  { q: 'Which of the two flats has a lift, and how big is it?', expect: ['68'], all: true },
  { q: 'Where does Jonas live and where does Mira live?', expect: ['Porto', 'Graz'], all: true },
  { q: 'Who serviced the boiler and when did the chimney sweep come?', expect: ['Osei', '9 September'], all: true },
  { q: 'What does a piano lesson cost and what does the swimming course cost?', expect: ['28', '95'], all: true },
  { q: 'Is the flat in Weber Street bigger or the canal flat, and which is cheaper?', expect: ['74', '68'], all: true },
  { q: 'Who serviced the boiler and who painted the hallway?', expect: ['Osei', 'nothing'], all: true },
  { q: 'What does the piano lesson cost compared to the guitar lesson?', expect: ['28', 'nothing'], all: true },
  { q: 'When is the dentist appointment and what did the vet charge?', expect: [], none: true },
  { q: 'Compare the prices of the two sofas', expect: [], none: true },
];
