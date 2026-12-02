// Fill-in answers with several blanks are written in many ways:
// "是 / 的", "是的", "是...的", "是……的", "是，的". Only the words and their
// order matter, so drop whitespace and the separators students put between blanks.
export const normalizeFillAnswer = (value: unknown): string => String(value ?? '')
  .toLowerCase()
  .replace(/[\s　]+/g, '')
  .replace(/[/／\\|…⋯·・、，,;；.。~～\-—_]+/g, '');

export const fillAnswerMatches = (userAnswer: unknown, acceptableAnswers: unknown): boolean => {
  const normalizedUser = normalizeFillAnswer(userAnswer);
  if (!normalizedUser) return false;
  return String(acceptableAnswers ?? '')
    .split('|')
    .map(normalizeFillAnswer)
    .filter(Boolean)
    .includes(normalizedUser);
};
