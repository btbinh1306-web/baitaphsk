// All teacher comments are saved in one Sheet cell, split by " | " and by real
// line breaks. Store a line break inside one comment as "↵" so it stays part of
// that comment, and turn it back into a line break when showing it.
const COMMENT_LINE_BREAK = '↵';

export const encodeCommentLineBreaks = (value: string): string => value
  .replace(/\r\n?/g, '\n')
  .split('\n')
  .map((line) => line.trimEnd())
  .join(COMMENT_LINE_BREAK)
  .trim();

export const decodeCommentLineBreaks = (value: string): string => value
  .split(COMMENT_LINE_BREAK)
  .join('\n');
