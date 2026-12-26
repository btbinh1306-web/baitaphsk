import { ExamLesson, Question, ReadingPassage } from '../types';
import { LessonItem } from '../types/lesson';

// Builds the exercises for 《中文水平考试 HSK 3.0（六级）全真模拟题集》. Each of the five
// tests becomes four separate exercises: 听力 (1–40), 阅读 (41–80), 写作 (81–82), 口语 (1–5).
// Time limits are the ones printed in the book: 听力约30, 阅读40, 写作45, 口语23分钟.

type Answer = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
type Row = [number: number, prompt: string, answer: Answer, options: string[]];

export interface QuanzhenTestData {
  number: number;
  listening: Row[];
  reading: Array<{ from: number; to: number; content: string; sentences?: string[]; questions: Row[] }>;
  writing: { q81: string; a81: string; q82: string; a82: string };
  speaking: { retell: [string, string]; q4: string; q5: string; a3: string; a4: string; a5: string };
}

// The recordings are not available yet. When a file arrives, put it in public/audio and
// add it here, e.g. 1: '/audio/hsk6_quanzhen_01.mp3'. The "chờ file nghe" notes then go away.
const LISTENING_AUDIO: Record<number, string> = {};

const PENDING_AUDIO_NOTE = 'File nghe sẽ được bổ sung sau, vui lòng chưa làm bài này.';

const emptyLesson = {
  mcQuestions: [],
  fillQuestions: [],
  arrangeQuestions: [],
  readingPassages: [],
  listeningQuestions: [],
  essayQuestions: [],
  speakingQuestions: [],
  translationQuestions: [],
  handwritingQuestions: []
};

const letter = (index: number) => String.fromCharCode(65 + index);

const buildListening = (test: QuanzhenTestData, base: string, name: string): ExamLesson => {
  const id = `${base}-listening`;
  const audio = LISTENING_AUDIO[test.number];
  const rows = test.listening.map(([number, prompt, correctAnswer, options]) => ({
    id: `${id}-l${number}`,
    number,
    prompt: prompt || '请选出与所听内容一致的一项。',
    correctAnswer,
    options: options.map((text, index) => ({ id: letter(index), text }))
  }));
  const item = (part: string, instruction: string, items: typeof rows, partAudio?: string): LessonItem => ({
    id: `${id}-${part}`,
    type: 'listening_text_choice',
    data: {
      instruction,
      items,
      showPinyin: false,
      playCount: 1,
      limitPlayCount: false,
      singlePass: true,
      hidePrompt: true,
      ...(partAudio ? { audio: partAudio } : {})
    }
  });
  const pending = audio ? '' : ` ${PENDING_AUDIO_NOTE}`;

  return {
    ...emptyLesson,
    id,
    title: `${name}听力`,
    level: 'HSK 6',
    description: `HSK 3.0 六级 全真模拟题${test.number} 听力部分：40 câu trắc nghiệm (第1—40题). Thời gian làm bài 30 phút.${pending}`,
    instruction: `听力部分共三部分：第一部分（1—8）请选出与所听内容一致的一项；第二部分（9—28）和第三部分（29—40）请选出正确答案。录音只播放一遍。${pending}`,
    timeLimitEnabled: true,
    timeLimitMinutes: 30,
    sections: [
      {
        id: `${id}-section`,
        title: '听力 · Nghe (40 câu)',
        items: [
          item('p1', `第一部分（第1—8题）：请选出与所听内容一致的一项。${pending}`, rows.slice(0, 8), audio),
          item('p2', '第二部分（第9—28题）：请选出正确答案。', rows.slice(8, 28)),
          item('p3', '第三部分（第29—40题）：请选出正确答案。', rows.slice(28))
        ]
      }
    ]
  };
};

const buildReading = (test: QuanzhenTestData, base: string, name: string): ExamLesson => {
  const id = `${base}-reading`;
  const partTitle = (from: number) =>
    from < 51 ? '阅读第一部分' : from < 61 ? '阅读第二部分（选句填空，其中一句为干扰项）' : '阅读第三部分';
  const readingPassages: ReadingPassage[] = test.reading.map((block) => ({
    id: `${id}-r${block.from}`,
    title: `${partTitle(block.from)} · ${block.from}—${block.to}`,
    // 51–60 share one A–F sentence list, printed under the passage in the book's order.
    content: block.sentences
      ? `${block.content}\n\n${block.sentences.map((text, index) => `${letter(index)}. ${text}`).join('\n')}`
      : block.content,
    questions: block.questions.map(([number, prompt, answer, options]): Question => ({
      id: `${id}-q${number}`,
      type: 'mc',
      prompt: `第${number}题：${prompt}`,
      options: block.sentences || options,
      answer: answer.charCodeAt(0) - 65,
      explanation: `正确答案：${answer}`,
      ...(block.sentences ? { keepOptionOrder: true } : {})
    }))
  }));

  return {
    ...emptyLesson,
    id,
    title: `${name}阅读`,
    level: 'HSK 6',
    description: `HSK 3.0 六级 全真模拟题${test.number} 阅读部分：40 câu trắc nghiệm (第41—80题) gồm chọn từ, chọn câu và đọc hiểu. Thời gian làm bài 40 phút.`,
    instruction: '本试卷共三部分：第一部分选词填空（41—50），第二部分选句填空（51—60，其中一句为干扰项），第三部分阅读理解（61—80）。请选出正确答案。',
    timeLimitEnabled: true,
    timeLimitMinutes: 40,
    readingPassages
  };
};

const buildWriting = (test: QuanzhenTestData, base: string, name: string): ExamLesson => {
  const id = `${base}-writing`;
  const essay = (number: number, kind: string, prompt: string, suggestedAnswer: string): Question => ({
    id: `${id}-w${number}`,
    type: 'essay',
    tier: 'tier3',
    prompt: `第${number}题：${kind}。${prompt}`,
    suggestedAnswer,
    maxScore: 10
  });

  return {
    ...emptyLesson,
    id,
    title: `${name}写作`,
    level: 'HSK 6',
    description: `HSK 3.0 六级 全真模拟题${test.number} 写作部分：2 câu viết (第81—82题) — 应用文 ≥150 chữ và 话题作文 ≥300 chữ. Thời gian làm bài 45 phút.`,
    instruction: '写作部分共2题。第81题不少于150字，第82题不少于300字。',
    timeLimitEnabled: true,
    timeLimitMinutes: 45,
    essayQuestions: [
      essay(81, '应用文写作', test.writing.q81, test.writing.a81),
      essay(82, '话题作文', test.writing.q82, test.writing.a82)
    ]
  };
};

const buildSpeaking = (test: QuanzhenTestData, base: string, name: string): ExamLesson => {
  const id = `${base}-speaking`;
  const { speaking } = test;
  const question = (number: number, prompt: string, reference: string, extra: Partial<Question>): Question => ({
    id: `${id}-s${number}`,
    type: 'speaking_record',
    prompt: `第${number}题：${prompt}`,
    referenceAnswers: [reference],
    teacherReviewRequired: true,
    maxScore: 10,
    ...extra
  });
  const retell = {
    taskGroup: 'listen_retell',
    taskGroupTitle: '第一部分 · 听后复述 (Nghe rồi thuật lại) — file nghe sẽ được bổ sung sau',
    responseSeconds: 90
  };
  const picture = {
    taskGroup: 'picture_speaking',
    taskGroupTitle: '第二部分 · 看图说话 (Nhìn tranh nói)',
    imageUrl: `/images/hsk6-quanzhen/speaking-0${test.number}.jpg`,
    imageAlt: `全真模拟题${test.number} 第3题的四张图片`,
    preparationSeconds: 180,
    responseSeconds: 120
  };
  const answer = {
    taskGroup: 'answer_question',
    taskGroupTitle: '第三部分 · 回答问题 (Trả lời câu hỏi)',
    preparationSeconds: 210,
    responseSeconds: 150
  };

  return {
    ...emptyLesson,
    id,
    title: `${name}口语`,
    level: 'HSK 6',
    description: `HSK 3.0 六级 全真模拟题${test.number} 口语部分：5 câu ghi âm — 听后复述 (câu 1–2), 看图说话 (câu 3), 回答问题 (câu 4–5). Thời gian làm bài 23 phút. File nghe câu 1–2 sẽ được bổ sung sau.`,
    instruction: '口语部分共5题：第1—2题听后复述（每题1.5分钟），第3题看图说话（2分钟），第4—5题回答问题（每题2.5分钟）。',
    timeLimitEnabled: true,
    timeLimitMinutes: 23,
    speakingQuestions: [
      question(1, '听后复述。（1.5分钟）', speaking.retell[0], retell),
      question(2, '听后复述。（1.5分钟）', speaking.retell[1], retell),
      question(3, '请根据这组图片说一段话。（2分钟）', speaking.a3, picture),
      question(4, `${speaking.q4}（2.5分钟）`, speaking.a4, answer),
      question(5, `${speaking.q5}（2.5分钟）`, speaking.a5, answer)
    ]
  };
};

export const buildQuanzhenExams = (test: QuanzhenTestData): ExamLesson[] => {
  const base = `hsk6-quanzhen-0${test.number}`;
  const name = `HSK 6 (3.0) - 全真模拟题 ${test.number} · `;
  return [
    buildListening(test, base, name),
    buildReading(test, base, name),
    buildWriting(test, base, name),
    buildSpeaking(test, base, name)
  ];
};
