const PUNCTUATION = /[，。？！、；：,.?!;:]/gu;

const countChars = (chars: string[]) => chars.reduce<Map<string, number>>((counts, char) => {
  counts.set(char, (counts.get(char) || 0) + 1);
  return counts;
}, new Map());

/**
 * Sentence-arrangement questions are graded by joining the chips the student
 * placed, so every punctuation mark in the expected sentence (。，？！…) must be
 * a chip the student can place. Adds the punctuation chips any accepted answer
 * needs; a student may leave a punctuation chip unused.
 */
export const withPunctuationChips = (wordChips: string[], acceptableAnswers: string) => {
  const answers = acceptableAnswers.split('|').map((answer) => answer.trim()).filter(Boolean);
  const mainAnswer = answers[0] || '';
  // Enough chips of each mark for whichever accepted answer needs the most.
  const needed = new Map<string, number>();
  answers.forEach((answer) => countChars(answer.match(PUNCTUATION) || []).forEach((count, mark) => {
    needed.set(mark, Math.max(needed.get(mark) || 0, count));
  }));
  const present = countChars(wordChips.filter((chip) => PUNCTUATION.test(chip) && chip.replace(PUNCTUATION, '') === ''));
  PUNCTUATION.lastIndex = 0;

  const chips = [...wordChips];
  needed.forEach((count, mark) => {
    for (let index = present.get(mark) || 0; index < count; index += 1) chips.push(mark);
  });

  const available = countChars(chips.join('').match(PUNCTUATION) || []);
  const fitsChips = (answer: string) => {
    const used = countChars(answer.match(PUNCTUATION) || []);
    // An answer may leave a punctuation chip unused (e.g. 他一下课就往外跑。 without
    // the comma of 一下课，他就往外跑。), but cannot need a mark that has no chip.
    return [...used.entries()].every(([mark, count]) => (available.get(mark) || 0) >= count);
  };
  const usable = answers.filter(fitsChips);

  return {
    wordChips: chips,
    acceptableAnswers: (usable.length ? usable : [mainAnswer]).join('|')
  };
};
