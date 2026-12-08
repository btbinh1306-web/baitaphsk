// Fill-in answers with several blanks are written in many ways:
// "是 / 的", "是的", "是...的", "是……的", "是，的". Only the words and their
// order matter, so drop whitespace and the separators students put between blanks.
export const normalizeFillAnswer = (value: unknown): string => String(value ?? '')
  .toLowerCase()
  .replace(/[\s　]+/g, '')
  .replace(/[/／\\|…⋯·・、，,;；.。~～\-—_]+/g, '');

// Blanks in a prompt: （　）, (  ), ____
const BLANK = /[（(][\s　]*[）)]|_{2,}/g;
const stripForSentence = (value: unknown): string => String(value ?? '')
  .toLowerCase()
  .replace(/[\s　]+/g, '')
  .replace(/[，。？！、；：,.?!;:"“”'‘’…]+/g, '');
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Students often copy the whole sentence with the blanks filled in
 * ("我们是来旅游的。" for "我们（　）来旅游（　）。"). When the answer is the
 * prompt with every blank filled, return what went into each blank.
 */
export const extractBlankFills = (userAnswer: unknown, prompt: unknown): string[] | null => {
  const parts = String(prompt ?? '').split(BLANK);
  if (parts.length < 2) return null;
  const fixedParts = parts.map(stripForSentence);
  if (!fixedParts.some(Boolean)) return null;
  const pattern = new RegExp(`^${fixedParts.map(escapeRegExp).join('(.+?)')}$`, 'u');
  const match = stripForSentence(userAnswer).match(pattern);
  return match ? match.slice(1) : null;
};

const matchesAccepted = (userAnswer: unknown, acceptableAnswers: unknown): boolean => {
  const normalizedUser = normalizeFillAnswer(userAnswer);
  if (!normalizedUser) return false;
  return String(acceptableAnswers ?? '')
    .split('|')
    .map(normalizeFillAnswer)
    .filter(Boolean)
    .includes(normalizedUser);
};

const splitBlankWords = (answer: string, blankCount: number): string[] | null => {
  if (blankCount === 1) {
    const word = stripForSentence(answer);
    return word ? [word] : null;
  }
  const words = answer
    .split(/[\s　/／\\、，,;；…⋯·・~～]+|\.{2,}/)
    .map(stripForSentence)
    .filter(Boolean);
  return words.length === blankCount ? words : null;
};

/**
 * A copied sentence may have typos outside the blanks ("你门就是他们得学生吧？"
 * for "你们就是她的学生（　）？"). Accept it when every blank word appears in its
 * place and the rest differs from the prompt by at most half its characters.
 * Blank characters must match exactly: substituting or dropping one is not allowed.
 */
const blankWordsMatchDespiteTypos = (userAnswer: unknown, prompt: unknown, acceptableAnswers: unknown): boolean => {
  const parts = String(prompt ?? '').split(BLANK).map(stripForSentence);
  if (parts.length < 2) return false;
  const fixedLength = parts.join('').length;
  if (!fixedLength) return false;
  const maxTypos = Math.max(2, Math.ceil(fixedLength / 2));
  const student = [...stripForSentence(userAnswer)];
  if (!student.length) return false;

  return String(acceptableAnswers ?? '').split('|').some((candidate) => {
    const words = splitBlankWords(candidate, parts.length - 1);
    if (!words) return false;
    const expected: { char: string; blank: boolean }[] = [];
    parts.forEach((part, index) => {
      [...part].forEach((char) => expected.push({ char, blank: false }));
      if (index < words.length) [...words[index]].forEach((char) => expected.push({ char, blank: true }));
    });

    // Edit distance from the expected sentence to the student's, where a blank
    // character can only be matched, never replaced or deleted.
    let previous = Array.from({ length: student.length + 1 }, (_, j) => j);
    for (let i = 1; i <= expected.length; i += 1) {
      const { char, blank } = expected[i - 1];
      const current = [blank ? Infinity : previous[0] + 1];
      for (let j = 1; j <= student.length; j += 1) {
        const same = char === student[j - 1];
        current[j] = Math.min(
          same ? previous[j - 1] : (blank ? Infinity : previous[j - 1] + 1),
          blank ? Infinity : previous[j] + 1,
          current[j - 1] + 1
        );
      }
      previous = current;
    }
    return previous[student.length] <= maxTypos;
  });
};

export const fillAnswerMatches = (userAnswer: unknown, acceptableAnswers: unknown, prompt?: unknown): boolean => {
  if (matchesAccepted(userAnswer, acceptableAnswers)) return true;
  if (!prompt) return false;
  const blankFills = extractBlankFills(userAnswer, prompt);
  if (blankFills && matchesAccepted(blankFills.join(' '), acceptableAnswers)) return true;
  return blankWordsMatchDespiteTypos(userAnswer, prompt, acceptableAnswers);
};
