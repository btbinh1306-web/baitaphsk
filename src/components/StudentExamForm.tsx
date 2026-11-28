import React, { useState, useEffect, useMemo, useRef } from 'react';
import { SAMPLE_EXAMS } from '../data/sampleExams';
import { AudioRecorder } from './AudioRecorder';
import { AnswerSnapshotItem, AudioRecordItem, ExamLesson, Question } from '../types';
import { submitToGas } from '../services/gasService';
import { speakText } from '../utils/tts';
import { getDriveAudioPlayerUrl, getDriveMediaPlayerUrl } from '../utils/audioUtils';
import { sanitizeExamSections } from '../utils/lessonParser';
import { groupExamsForSelection } from '../utils/examGrouping';
import { ExerciseRenderer } from './ExerciseRenderer';
import { StructuredBlockAudio } from './exercises/HskStructuredExercise';
import { MatchingBoard } from './exercises/MatchingBoard';
import {
  getQuestionAnchor,
  getStructuredQuestionRows,
  gradeStructuredSections,
  isStructuredExerciseItem,
  StructuredAnswerMap,
  getStructuredExerciseLabel
} from '../utils/structuredExercises';
import { getQuestionMaxScore } from '../utils/teacherScoring';
import {
  ErrorCorrectionAnswer,
  formatErrorCorrectionAnswer,
  isErrorCorrectionAnswered,
  parseErrorCorrectionAnswer,
  serializeErrorCorrectionAnswer
} from '../utils/errorCorrection';
import { HandwritingExerciseView, HandwritingExerciseViewHandle } from './exercises/HandwritingExerciseView';
import { loadFormDraft, saveListeningProgress, useStudentFormDraft } from '../hooks/useStudentFormDraft';
import { useStudentExamCatalog } from '../hooks/useStudentExamCatalog';
import {
  Send,
  CheckCircle2,
  Copy,
  ArrowRight,
  User,
  BookOpen,
  AlertCircle,
  Volume2,
  Lock,
  Unlock,
  RotateCcw,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Check,
  FileText,
  HelpCircle,
  Headphones,
  Layers,
  Pencil,
  Image as ImageIcon,
  Plus,
  Clock
} from 'lucide-react';

interface StudentExamFormProps {
  customExams?: ExamLesson[];
  deletedExamIds?: string[];
  onSuccessNavigateToResult: (submissionId: string) => void;
}

const getTranslationPromptText = (prompt: string): string =>
  prompt
    .trim()
    .replace(/^Dịch(?:\s+sang\s+tiếng\s+Trung)?(?:\s*(?:&|và)\s*Ghi âm(?:\s+phát âm)?)?\s*:\s*/iu, '')
    .replace(/^\s*[“"](.*)[”"]\s*$/u, '$1')
    .trim();

const createSubmissionId = (): string =>
  `submission-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const formatRemainingTime = (seconds: number): string => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
};

// 宋体 for Chinese word chips: Songti SC on macOS/iOS, SimSun on Windows.
const SONGTI_FONT_STYLE: React.CSSProperties = {
  fontFamily: '"Songti SC", "STSong", "SimSun", "宋体", "Noto Serif SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
};

// Given-word box for HSK2 lessons (fill-in word bank and writing prompts).
const GivenWordBank: React.FC<{ words: string[]; label?: string; className?: string }> = ({ words, label, className = '' }) => (
  <div className={`bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300/80 rounded-xl p-4 shadow-xs space-y-2 ${className}`}>
    {label && (
      <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs uppercase tracking-wider">
        <Sparkles className="w-4 h-4 shrink-0 text-emerald-600" />
        <span>{label}</span>
      </div>
    )}
    <div className="flex flex-wrap gap-2.5 pt-1">
      {words.map((word, index) => (
        <span
          key={`${word}-${index}`}
          style={SONGTI_FONT_STYLE}
          className="px-3.5 py-1.5 bg-white border border-emerald-300 text-emerald-950 font-bold text-lg rounded-lg shadow-2xs cursor-default"
        >
          {word}
        </span>
      ))}
    </div>
  </div>
);

const getFillGroupDisplayTitle = (title?: string): string | undefined => {
  const displayTitle = title?.replace(/^Nhóm\s+\d+\s*·?\s*/u, '').trim();
  return displayTitle || undefined;
};

interface ExamNavigationItem {
  id: string;
  label: string;
  target: string;
  answered: boolean;
}

interface ExamNavigationSubgroup {
  id: string;
  title: string;
  items: ExamNavigationItem[];
}

interface ExamNavigationGroup {
  id: string;
  title: string;
  subgroups: ExamNavigationSubgroup[];
}

interface EssayQuestionGroup {
  key: string;
  title: string;
  questions: Question[];
}

interface TaskQuestionGroup {
  key: string;
  title: string;
  instruction?: string;
  questions: Question[];
}

// Split a flat section into "Bài 1, Bài 2..." blocks by taskGroup. Sections
// without task groups stay one untitled block, so older lessons look the same.
const getTaskQuestionGroups = (questions: Question[]): TaskQuestionGroup[] => {
  if (!questions.some((question) => question.taskGroupTitle)) {
    return [{ key: 'all', title: '', questions }];
  }
  const groups: TaskQuestionGroup[] = [];
  questions.forEach((question) => {
    const key = question.taskGroup || question.taskGroupTitle || 'other';
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.questions.push(question);
    } else {
      groups.push({ key, title: question.taskGroupTitle || '', instruction: question.instruction, questions: [question] });
    }
  });
  return groups;
};

// A "nối" set: every item shares the same fixed A–J list, so it is shown as a
// two-column matching board instead of one card per item.
const isMatchingGroup = (questions: Question[]) => {
  const options = questions[0]?.options;
  return questions.length > 1 && Boolean(options && options.length > 2) && questions.every((question) => (
    question.keepOptionOrder && question.options?.join('\n') === options?.join('\n')
  ));
};

// Short options (single words like "A. 截止") sit side by side: one row of 3–4 on
// wider screens, two per row on phones. Longer options keep one per line.
const getOptionGridClass = (options: string[]) => {
  const isShort = options.every((option) => option.replace(/^[A-H][.)、]\s*/u, '').length <= 8);
  if (options.length === 2) return 'grid grid-cols-2 gap-2 pt-1';
  if (isShort && options.length <= 4) {
    return `grid grid-cols-2 gap-2 pt-1 ${options.length === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`;
  }
  return 'grid grid-cols-1 gap-2 pt-1';
};

const TaskGroupHeading: React.FC<{ index: number; group: TaskQuestionGroup; tone: 'teal' | 'blue' }> = ({ index, group, tone }) => (
  <div className={`rounded-xl border px-4 py-3 ${tone === 'teal' ? 'border-teal-200 bg-teal-50/60' : 'border-blue-200 bg-blue-50/60'}`}>
    <div className="flex items-center justify-between gap-3">
      <h4 className={`text-base font-extrabold ${tone === 'teal' ? 'text-teal-950' : 'text-blue-950'}`}>
        Bài {index + 1}{group.title ? ` · ${group.title}` : ''}
      </h4>
      <span className={`shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-bold ${tone === 'teal' ? 'text-teal-800' : 'text-blue-800'}`}>
        {group.questions.length} câu
      </span>
    </div>
    {group.instruction && <p className="mt-1 text-sm text-slate-700">{group.instruction}</p>}
  </div>
);

const QuestionImage: React.FC<{ question: Question; label: string }> = ({ question, label }) => (
  question.imageUrl ? (
    <img
      src={getDriveMediaPlayerUrl(question.imageUrl)}
      alt={question.imageAlt || `Hình ảnh ${label}`}
      loading="lazy"
      className="max-h-80 max-w-full rounded-xl border border-slate-200 object-contain bg-white shadow-2xs"
    />
  ) : null
);

const getEssayQuestionGroups = (questions: Question[]): EssayQuestionGroup[] => {
  const taskGroups = new Map<string, EssayQuestionGroup>();
  questions.forEach((question) => {
    if (!question.taskGroup) return;
    const group = taskGroups.get(question.taskGroup) || {
      key: question.taskGroup,
      title: question.taskGroupTitle || 'Bài viết',
      questions: []
    };
    group.questions.push(question);
    taskGroups.set(question.taskGroup, group);
  });
  if (taskGroups.size > 0) return Array.from(taskGroups.values());

  const errorCorrectionQuestions = questions.filter((question) => question.type === 'error_correction');
  const writingQuestions = questions.filter((question) => question.type !== 'error_correction');
  const groups: EssayQuestionGroup[] = [];

  if (errorCorrectionQuestions.length > 0) {
    groups.push({
      key: 'error-correction',
      title: 'Bài 1: Phán đoán đúng sai, sửa câu sai',
      questions: errorCorrectionQuestions
    });
  }

  if (writingQuestions.length > 0) {
    groups.push({
      key: 'writing',
      title: `Bài 2: ${writingQuestions[0].prompt || 'Viết đoạn văn'}`,
      questions: writingQuestions
    });
  }

  return groups;
};

const ExamQuestionNavigator: React.FC<{
  groups: ExamNavigationGroup[];
  answered: number;
  total: number;
}> = ({ groups, answered, total }) => {
  const progressRatio = total > 0 ? Math.min(answered / total, 1) : 0;
  const circumference = 2 * Math.PI * 50;

  return (
    <aside className="lg:sticky lg:top-36 lg:z-10 lg:self-start">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:flex lg:max-h-[calc(100vh-9rem)] lg:flex-col">
        <div className="shrink-0">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Bảng câu hỏi</p>
            <p className="text-xs font-semibold text-slate-500">Tổng {total} câu</p>
          </div>
          <div className="border-b border-slate-100 py-5 text-center">
            <div
              className="relative mx-auto h-32 w-32"
              role="progressbar"
              aria-label="Tiến độ làm bài"
              aria-valuemin={0}
              aria-valuemax={Math.max(total, 1)}
              aria-valuenow={answered}
            >
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" strokeWidth="8" className="text-slate-200" />
                <circle
                  cx="60"
                  cy="60"
                  r="50"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - progressRatio)}
                  className="text-emerald-500 transition-[stroke-dashoffset] duration-300"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-3xl font-black text-slate-800">
                {answered}/{total}
              </span>
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-500">Tiến độ làm bài</p>
            <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded bg-emerald-500" aria-hidden="true" />
                Đã làm {answered}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded bg-slate-200" aria-hidden="true" />
                Chưa làm {Math.max(total - answered, 0)}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-2 space-y-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {groups.map((group) => (
            <section key={group.id}>
              <p className="truncate text-[10px] font-extrabold leading-3 text-slate-700" title={group.title}>{group.title}</p>
              <div className="mt-1 space-y-1.5">
                {group.subgroups.map((subgroup) => (
                  <div key={subgroup.id}>
                    <p className="mb-1 truncate text-[9px] font-bold leading-3 text-slate-500" title={subgroup.title}>{subgroup.title}</p>
                    <div className="grid grid-cols-5 gap-1">
                      {subgroup.items.map((item) => (
                        <a
                          key={item.id}
                          href={`#${item.target}`}
                          aria-label={`Đi tới câu ${item.label}`}
                          className={`flex min-h-6 items-center justify-center rounded-md border px-0.5 text-[10px] font-bold transition hover:border-teal-500 hover:bg-teal-50 ${
                            item.answered
                              ? 'border-teal-300 bg-teal-50 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {item.label}
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
  </aside>
  );
};

const hasPinyinContent = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasPinyinContent);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) => (
    (key === 'pinyin' && typeof child === 'string' && child.trim().length > 0) || hasPinyinContent(child)
  ));
};

const answerTextForQuestion = (question: Question, answer: unknown): string => {
  if (answer === undefined || answer === null || answer === '') return '';
  if (typeof answer === 'number' && question.options) {
    return question.options[answer] || `Đáp án ${String.fromCharCode(65 + answer)}`;
  }
  return String(answer);
};

export const StudentExamForm: React.FC<StudentExamFormProps> = ({
  customExams = [],
  deletedExamIds = [],
  onSuccessNavigateToResult
}) => {
  const { allExams } = useStudentExamCatalog(customExams, deletedExamIds);

  const filteredExams = allExams;
  const examGroups = useMemo(() => groupExamsForSelection(filteredExams), [filteredExams]);

  // Load draft from localStorage on initial mount
  const initialDraft = useMemo(() => loadFormDraft(), []);
  const draftExamId = initialDraft?.selectedExamId || '';
  const initialExamId = draftExamId;

  const [studentName, setStudentName] = useState(() => initialDraft?.studentName || '');
  const [studentClass, setStudentClass] = useState(() => initialDraft?.studentClass || '');
  const [selectedExamGroupLabel, setSelectedExamGroupLabel] = useState(() => {
    if (initialExamId && initialDraft?.selectedExamGroupLabel) return initialDraft.selectedExamGroupLabel;
    return examGroups.find((group) => group.exams.some((exam) => exam.id === initialExamId))?.label || '';
  });
  const [selectedExamId, setSelectedExamId] = useState(() => initialExamId);
  const examsInSelectedGroup =
    examGroups.find((group) => group.label === selectedExamGroupLabel)?.exams || [];

  // Vocabulary lock state - per exam
  const [vocabUnlocked, setVocabUnlocked] = useState<Record<string, boolean>>(
    () => initialDraft?.vocabUnlocked || {}
  );
  const [showVocabTable, setShowVocabTable] = useState(true);

  // Exam answers state
  const [mcAnswers, setMcAnswers] = useState<Record<string, number>>(
    () => initialDraft?.mcAnswers || {}
  );
  const [fillAnswers, setFillAnswers] = useState<Record<string, string>>(
    () => initialDraft?.fillAnswers || {}
  );
  const [arrangeAnswers, setArrangeAnswers] = useState<Record<string, string[]>>(
    () => initialDraft?.arrangeAnswers || {}
  );
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>(
    () => initialDraft?.essayAnswers || {}
  );
  const [questionComments, setQuestionComments] = useState<Record<string, string>>(
    () => initialDraft?.questionComments || {}
  );
  const [unlockedReference, setUnlockedReference] = useState<Record<string, boolean>>(
    () => initialDraft?.unlockedReference || {}
  );
  const [audioRecords, setAudioRecords] = useState<Record<string, AudioRecordItem>>({});
  const [showSpeakingPinyin, setShowSpeakingPinyin] = useState(false);
  const [showStructuredPinyin, setShowStructuredPinyin] = useState(true);
  const [additionalAudioSlots, setAdditionalAudioSlots] = useState<
    Array<{ id: string; record?: AudioRecordItem }>
  >([]);
  const [structuredAnswers, setStructuredAnswers] = useState<StructuredAnswerMap>(
    () => initialDraft?.structuredAnswers || {}
  );
  const [submissionId, setSubmissionId] = useState(() => initialDraft?.submissionId || createSubmissionId());
  const [listeningPlayCounts, setListeningPlayCounts] = useState<Record<string, number>>(
    () => initialDraft?.listeningPlayCounts || {}
  );
  const listeningPlayCountsRef = useRef<Record<string, number>>(initialDraft?.listeningPlayCounts || {});
  const [timeLimitStartedAt, setTimeLimitStartedAt] = useState<number | null>(
    () => initialDraft?.timeLimitStartedAt || null
  );

  // UI status
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const handwritingViewRef = useRef<HandwritingExerciseViewHandle>(null);
  const timedSubmitRef = useRef<() => void>(() => undefined);
  const timedSubmitTriggeredRef = useRef(false);

  // Persist form draft automatically in localStorage
  const { clearDraft } = useStudentFormDraft(
    {
      studentName,
      studentClass,
      selectedExamGroupLabel,
      selectedExamId,
      submissionId,
      timeLimitStartedAt: timeLimitStartedAt || undefined,
      vocabUnlocked,
      mcAnswers,
      fillAnswers,
      arrangeAnswers,
      essayAnswers,
      questionComments,
      unlockedReference,
      structuredAnswers,
      listeningPlayCounts,
    },
    !!submittedId
  );

  const rawCurrentExam: ExamLesson =
    allExams.find((e) => e.id === selectedExamId) || allExams[0] || SAMPLE_EXAMS[0];

  const currentExam: ExamLesson = useMemo(() => {
    const exam = sanitizeExamSections(rawCurrentExam);
    if (exam.id === 'hsk1-mock-02' || /đề tổng hợp 1-15/i.test(exam.title)) {
      return { ...exam, timeLimitEnabled: false, timeLimitMinutes: 0 };
    }
    return exam;
  }, [rawCurrentExam]);
  const isHsk2Bai1 = currentExam.id === 'hsk2-bai1-word';
  const isHsk2Bai2 = currentExam.id === 'hsk2-bai2-word';
  const isHsk2Bai3 = currentExam.id === 'hsk2-bai3-word';
  const isHsk2Bai4 = currentExam.id === 'hsk2-bai4-ni-chuan-hongse-de-hen-haokan';
  const isHsk2Bai5 = currentExam.id === 'hsk2-bai5-diyici-qu-zhongguo-pengyou-jia';
  const isHsk2Bai6 = currentExam.id === 'hsk2-bai6-xiaoxue-shengri-kuaile';
  const isHsk2Bai7 = currentExam.id === 'hsk2-bai7-ta-lanqiu-da-de-hen-hao';
  const isHsk2Bai8 = currentExam.id === 'hsk2-bai8-xiaoxue-shengri-kuaile';
  const isHsk2Bai9 = currentExam.id === 'hsk2-bai9-meiyou-zuotian-na-me-re';
  const isHsk2Bai10 = currentExam.id === 'hsk2-bai10-jiuyaokaoshile';
  const isHsk2Bai11 = currentExam.id === 'hsk2-bai11-wo-zui-xihuan-chi-zhongguo-cai';
  const isHsk2Bai2To7 = isHsk2Bai2 || isHsk2Bai3 || isHsk2Bai4 || isHsk2Bai5 || isHsk2Bai6 || isHsk2Bai7;
  const isHsk2Bai12 = currentExam.id === 'hsk2-bai12-zheli-bi-beijing-leng-duo-le';
  const isHsk2Bai13 = currentExam.id === 'hsk2-bai13-women-ai-shang-zhongwen-ke';
  const isHsk2Bai14 = currentExam.id === 'hsk2-bai14-yigeren-guonian-duo-mei-yisi-a';
  const isHsk2Bai15 = currentExam.id === 'hsk2-bai15-wo-xiang-zai-qu-yici-zhongguo';
  const isHsk2Bai2To8 = isHsk2Bai2To7 || isHsk2Bai8 || isHsk2Bai9 || isHsk2Bai10 || isHsk2Bai11 || isHsk2Bai12 || isHsk2Bai13 || isHsk2Bai14 || isHsk2Bai15;
  const isStructuredHsk2Lesson = isHsk2Bai1 || isHsk2Bai2To8;

  const hasExamPinyin = useMemo(() => hasPinyinContent(currentExam), [currentExam]);

  const speakingTaskGroups = useMemo(() => {
    const groups = new Map<string, { title: string; questions: Question[] }>();
    currentExam.speakingQuestions.forEach((question) => {
      const key = question.taskGroup || 'speaking';
      const existing = groups.get(key);
      if (existing) existing.questions.push(question);
      else groups.set(key, { title: question.taskGroupTitle || 'Kỹ năng nói', questions: [question] });
    });
    return Array.from(groups.entries()).map(([key, group]) => ({ key, ...group }));
  }, [currentExam.speakingQuestions]);

  const listeningQuestionItems = useMemo(
    () => currentExam.listeningQuestions.flatMap((question) => question.subQuestions?.length ? question.subQuestions : [question]),
    [currentExam.listeningQuestions]
  );

  const navigationGroups = useMemo<ExamNavigationGroup[]>(() => {
    const groups: ExamNavigationGroup[] = [];
    const addGroup = (id: string, title: string, subgroups: ExamNavigationSubgroup[]) => {
      const nonEmptySubgroups = subgroups.filter((subgroup) => subgroup.items.length > 0);
      if (nonEmptySubgroups.length > 0) groups.push({ id, title, subgroups: nonEmptySubgroups });
    };

    currentExam.sections?.forEach((section, sectionIndex) => {
      const subgroups: ExamNavigationSubgroup[] = [];
      let fallbackNumber = 1;

      section.items.forEach((item, itemIndex) => {
        if (isStructuredExerciseItem(item)) {
          const items = getStructuredQuestionRows(item).map((row) => {
            const number = row.number || fallbackNumber;
            fallbackNumber += 1;
            return {
              id: row.key,
              label: String(number),
              target: getQuestionAnchor(row.key),
              answered: Boolean(structuredAnswers[row.key]?.trim())
            };
          });
          const title = getStructuredExerciseLabel(item) || `Dạng ${itemIndex + 1}`;
          subgroups.push({ id: `${section.id || sectionIndex}-${item.id}`, title, items });
          return;
        }

        subgroups.push({
          id: `${section.id || sectionIndex}-${item.id}`,
          title: item.type || `Dạng ${itemIndex + 1}`,
          items: [{
            id: item.id,
            label: String(fallbackNumber),
            target: getQuestionAnchor(item.id),
            answered: Boolean(structuredAnswers[item.id]?.trim())
          }]
        });
        fallbackNumber += 1;
      });

      addGroup(`structured-${section.id || sectionIndex}`, section.title || `Phần ${sectionIndex + 1}`, subgroups);
    });

    addGroup('multiple-choice', 'Trắc nghiệm', [{
      id: 'multiple-choice-items',
      title: 'Câu hỏi trắc nghiệm',
      items: currentExam.mcQuestions.map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: mcAnswers[question.id] !== undefined
      }))
    }]);

    const fillNavigationGroups = new Map<string, { key: string; title?: string; questions: Question[] }>();
    (currentExam.fillQuestions || []).forEach((question) => {
      const key = question.fillGroup || `tier:${question.tier || 'tier1'}`;
      const displayTitle = getFillGroupDisplayTitle(question.fillGroupTitle);
      const group = fillNavigationGroups.get(key) || { key, title: displayTitle, questions: [] };
      if (!group.title && displayTitle) group.title = displayTitle;
      group.questions.push(question);
      fillNavigationGroups.set(key, group);
    });
    addGroup('fill', isHsk2Bai1 ? 'IV. 写作 · Bài 1' : isHsk2Bai2 || isHsk2Bai3 ? 'II. 阅读 · Bài 3' : 'Điền từ', Array.from(fillNavigationGroups.values()).map((group, groupIndex) => ({
      id: `fill-${group.key}`,
      title: `Bài ${groupIndex + 1}${group.title ? ` · ${group.title}` : ''}`,
      items: group.questions.map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: Boolean(fillAnswers[question.id]?.trim())
      }))
    })));

    addGroup('arrange', isHsk2Bai1 ? 'IV. 写作 · Bài 2' : isHsk2Bai2To8 ? 'III. 写作 · Bài 1' : 'Sắp xếp câu', [{
      id: 'arrange-items',
      title: 'Sắp xếp câu',
      items: (currentExam.arrangeQuestions || []).map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: (arrangeAnswers[question.id] || []).length > 0
      }))
    }]);

    addGroup('listening', isStructuredHsk2Lesson ? 'I. 听力 · Nghe' : 'Luyện nghe', [{
      id: 'listening-items',
      title: 'Bài nghe',
      items: listeningQuestionItems.map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: question.type === 'listening_fill' || question.type === 'listening_fill_in_blank'
          ? Boolean(fillAnswers[question.id]?.trim())
          : mcAnswers[question.id] !== undefined
      }))
    }]);

    currentExam.readingPassages?.forEach((passage, passageIndex) => {
      addGroup(`reading-${passage.id || passageIndex}`, passage.title || `Đọc ${passageIndex + 1}`, [{
        id: `${passage.id || passageIndex}-items`,
        title: 'Câu hỏi đọc hiểu',
        items: passage.questions.map((question, index) => ({
          id: question.id,
          label: String(index + 1),
          target: getQuestionAnchor(question.id),
          answered: question.options
            ? mcAnswers[question.id] !== undefined
            : question.type === 'fill'
              ? Boolean(fillAnswers[question.id]?.trim())
              : Boolean(essayAnswers[question.id]?.trim())
        }))
      }]);
    });

    addGroup('essay', isHsk2Bai1 ? 'IV. 写作 · Bài 3–5' : isHsk2Bai2To8 ? 'III. 写作 · Bài 2–4' : 'Viết & tự luận', getEssayQuestionGroups(currentExam.essayQuestions).map((group) => ({
      id: `essay-${group.key}`,
      title: group.title,
      items: group.questions.map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: question.type === 'error_correction'
          ? isErrorCorrectionAnswered(essayAnswers[question.id])
          : Boolean(essayAnswers[question.id]?.trim())
      }))
    })));

    addGroup('speaking', isHsk2Bai1 ? 'II. 口语 · Nói' : isHsk2Bai2To8 ? 'IV. 口语 · Nói' : 'Kỹ năng nói', [{
      id: 'speaking-items',
      title: 'Bài nói',
      items: currentExam.speakingQuestions.map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: Boolean(audioRecords[question.id])
      }))
    }]);

    addGroup('translation', isStructuredHsk2Lesson ? 'V. 翻译 · Dịch' : 'Kỹ năng dịch', [{
      id: 'translation-items',
      title: 'Bài dịch',
      items: (currentExam.translationQuestions || []).map((question, index) => ({
        id: question.id,
        label: String(index + 1),
        target: getQuestionAnchor(question.id),
        answered: Boolean(essayAnswers[question.id]?.trim() || audioRecords[question.id])
      }))
    }]);

    if (isStructuredHsk2Lesson) {
      const sectionOrder = (id: string) => {
        if (id.startsWith('reading-')) return isHsk2Bai2To8 ? 20 : 30;
        if (isHsk2Bai2To8) {
          return ({ listening: 10, fill: 21, arrange: 30, essay: 31, speaking: 40, translation: 50 }[id] ?? 0);
        }
        return ({ listening: 10, speaking: 40, fill: 20, arrange: 21, essay: 22, translation: 50 }[id] ?? 0);
      };
      groups.sort((a, b) => sectionOrder(a.id) - sectionOrder(b.id));
    }

    return groups;
  }, [
    arrangeAnswers,
    audioRecords,
    currentExam,
    essayAnswers,
    fillAnswers,
    isHsk2Bai1,
    isHsk2Bai2,
    isHsk2Bai3,
    isHsk2Bai4,
    isHsk2Bai5,
    isHsk2Bai6,
    isHsk2Bai7,
    isHsk2Bai8,
    isHsk2Bai2To8,
    isStructuredHsk2Lesson,
    listeningQuestionItems,
    mcAnswers,
    structuredAnswers
  ]);

  const navigationTotal = navigationGroups.reduce(
    (total, group) => total + group.subgroups.reduce((subgroupTotal, subgroup) => subgroupTotal + subgroup.items.length, 0),
    0
  );
  const navigationAnswered = navigationGroups.reduce(
    (total, group) => total + group.subgroups.reduce(
      (subgroupTotal, subgroup) => subgroupTotal + subgroup.items.filter((item) => item.answered).length,
      0
    ),
    0
  );

  const structuredAudioScope = useMemo(() => {
    const studentId = `${studentName.trim().toLocaleLowerCase()}::${studentClass.trim().toLocaleLowerCase()}`;
    return `${studentId || 'anonymous'}::${submissionId}::${currentExam.id}`;
  }, [studentName, studentClass, submissionId, currentExam.id]);

  const handleStructuredAudioAttempt = (key: string): { allowed: boolean; count: number } => {
    const current = listeningPlayCountsRef.current[key] || 0;
    const max = 2;
    if (current >= max) return { allowed: false, count: current };

    const next = { ...listeningPlayCountsRef.current, [key]: current + 1 };
    listeningPlayCountsRef.current = next;
    setListeningPlayCounts(next);
    saveListeningProgress({
      studentName,
      studentClass,
      selectedExamGroupLabel,
      selectedExamId,
      submissionId,
      listeningPlayCounts: next
    });
    return { allowed: true, count: current + 1 };
  };

  const shuffledArrangeChips = useMemo(() => {
    const pools = new Map<string, string[]>();

    (currentExam.arrangeQuestions || []).forEach((question) => {
      const chips = [...(question.wordChips || [])];
      for (let index = chips.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [chips[index], chips[randomIndex]] = [chips[randomIndex], chips[index]];
      }

      // Avoid showing the original order by chance when a question has several chips.
      if (chips.length > 1 && chips.every((chip, index) => chip === question.wordChips?.[index])) {
        [chips[0], chips[chips.length - 1]] = [chips[chips.length - 1], chips[0]];
      }

      pools.set(question.id, chips);
    });

    return pools;
  }, [currentExam.arrangeQuestions]);

  const shuffledChoiceOptions = useMemo(() => {
    const pools = new Map<string, Array<{ text: string; originalIndex: number }>>();
    const addQuestion = (question: Question) => {
      if (!question.options || question.options.length < 2 || question.keepOptionOrder) return;
      // Keep "Đúng / Sai" in their natural order.
      if (question.options.length === 2 && question.options[0] === 'Đúng' && question.options[1] === 'Sai') return;

      const options = question.options.map((text, originalIndex) => ({ text, originalIndex }));
      for (let index = options.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [options[index], options[randomIndex]] = [options[randomIndex], options[index]];
      }

      if (options.every((option, index) => option.originalIndex === index)) {
        [options[0], options[options.length - 1]] = [options[options.length - 1], options[0]];
      }

      pools.set(question.id, options);
    };

    currentExam.mcQuestions.forEach(addQuestion);
    currentExam.listeningQuestions.forEach((question) => {
      addQuestion(question);
      question.subQuestions?.forEach(addQuestion);
    });
    currentExam.readingPassages?.forEach((passage) => passage.questions.forEach(addQuestion));

    return pools;
  }, [currentExam.mcQuestions, currentExam.listeningQuestions, currentExam.readingPassages]);

  const groupedFillQuestions = useMemo(() => {
    if (!currentExam.fillQuestions) return [];
    const groups: { key: string; tier: string; title?: string; wordBank?: string[]; questions: typeof currentExam.fillQuestions }[] = [];
    const shuffleWordBank = (words: string[]) => {
      const shuffled = [...words];
      for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
      }

      // Avoid showing the source order by chance when there are several words.
      if (shuffled.length > 1 && shuffled.every((word, index) => word === words[index])) {
        [shuffled[0], shuffled[shuffled.length - 1]] = [
          shuffled[shuffled.length - 1],
          shuffled[0],
        ];
      }

      return shuffled;
    };

    currentExam.fillQuestions.forEach((q) => {
      const tierKey = q.tier || 'tier1';
      const groupKey = q.fillGroup || `tier:${tierKey}`;
      let g = groups.find((item) => item.key === groupKey);
      if (!g) {
        g = { key: groupKey, tier: tierKey, title: getFillGroupDisplayTitle(q.fillGroupTitle), wordBank: [], questions: [] };
        groups.push(g);
      }
      const displayTitle = getFillGroupDisplayTitle(q.fillGroupTitle);
      if (!g.title && displayTitle) g.title = displayTitle;
      if (q.wordBank?.length) {
        const existingWords = g.wordBank || [];
        g.wordBank = q.wordBank.reduce<string[]>((words, word) => {
          const normalizedWord = word.trim();
          if (normalizedWord && !words.includes(normalizedWord)) {
            words.push(normalizedWord);
          }
          return words;
        }, [...existingWords]);
      }
      g.questions.push(q);
    });
    return groups.map((group) => {
      const showAnswerOnlyWordBank = /^hsk1-bai(?:6|7|8|9|10|11|12|13|14|15)(?:-|$)/i.test(currentExam.id);
      const answerWords = group.questions
        .map((question) => {
          const answer = typeof question.answer === 'string'
            ? question.answer
            : question.acceptableAnswers?.split('|')[0];
          return answer?.trim();
        })
        .filter((word): word is string => Boolean(word));

      return {
        ...group,
        wordBank: shuffleWordBank(showAnswerOnlyWordBank ? answerWords : (group.wordBank || [])),
      };
    });
  }, [currentExam.id, currentExam.fillQuestions]);

  const essayQuestionGroups = useMemo(
    () => getEssayQuestionGroups(currentExam.essayQuestions),
    [currentExam.essayQuestions]
  );

  const isAggregateExam = /tổng hợp|tong-hop/i.test(`${currentExam.id} ${currentExam.title}`);
  const hasVocabList = !isAggregateExam && !!(currentExam.vocabList && currentExam.vocabList.length > 0);
  // Strictly enforce: if exam has vocab list, questions MUST stay locked until user clicks "Đã học xong"
  const isVocabDone = !hasVocabList || !!vocabUnlocked[currentExam.id];
  const timeLimitMinutes = currentExam.timeLimitEnabled && Number.isFinite(currentExam.timeLimitMinutes)
    ? Math.max(1, Math.round(currentExam.timeLimitMinutes || 0))
    : 0;
  const isTimedExam = timeLimitMinutes > 0;
  const hasRequiredStudentInfo = Boolean(studentName.trim() && studentClass.trim());
  const isExamContentVisible = Boolean(
    selectedExamId && (!isTimedExam || (hasRequiredStudentInfo && timeLimitStartedAt))
  );
  const isExamLayoutVisible = isExamContentVisible && isVocabDone;
  const canStartTimedExam = Boolean(
    selectedExamId && hasRequiredStudentInfo && isVocabDone
  );

  const resetExamProgress = () => {
    setVocabUnlocked({});
    setShowVocabTable(true);
    setMcAnswers({});
    setFillAnswers({});
    setArrangeAnswers({});
    setEssayAnswers({});
    setQuestionComments({});
    setUnlockedReference({});
    setAudioRecords({});
    setAdditionalAudioSlots([]);
    setStructuredAnswers({});
    listeningPlayCountsRef.current = {};
    setListeningPlayCounts({});
    setSubmissionId(createSubmissionId());
    setTimeLimitStartedAt(null);
    setSubmittedId(null);
    setSubError(null);
    setRemainingSeconds(null);
    setAutoSubmitted(false);
    timedSubmitRef.current = () => undefined;
    timedSubmitTriggeredRef.current = false;
  };

  const handleSelectExam = (examId: string) => {
    resetExamProgress();
    setSelectedExamId(examId);
  };

  const handleSelectExamGroup = (groupLabel: string) => {
    resetExamProgress();
    setSelectedExamGroupLabel(groupLabel);
    setSelectedExamId('');
  };

  const handleUnlockExam = () => {
    setVocabUnlocked((prev) => ({ ...prev, [currentExam.id]: true }));
    setShowVocabTable(false);
  };

  const handleStartTimedExam = () => {
    if (!canStartTimedExam || timeLimitStartedAt) return;

    const startedAt = Date.now();
    setTimeLimitStartedAt(startedAt);
    saveListeningProgress({
      studentName,
      studentClass,
      selectedExamGroupLabel,
      selectedExamId,
      submissionId,
      timeLimitStartedAt: startedAt
    });
  };

  const handleMcSelect = (qId: string, optionIdx: number) => {
    setMcAnswers((prev) => ({ ...prev, [qId]: optionIdx }));
  };

  const handleMcClear = (qId: string) => {
    setMcAnswers((prev) => {
      const next = { ...prev };
      delete next[qId];
      return next;
    });
  };

  const handleFillChange = (qId: string, value: string) => {
    setFillAnswers((prev) => ({ ...prev, [qId]: value }));
  };

  const handleChipClick = (qId: string, chip: string, isAvailable: boolean, chipIdxInOrdered?: number) => {
    setArrangeAnswers((prev) => {
      const currentOrdered = prev[qId] || [];
      if (isAvailable) {
        return { ...prev, [qId]: [...currentOrdered, chip] };
      } else if (chipIdxInOrdered !== undefined) {
        const updated = [...currentOrdered];
        updated.splice(chipIdxInOrdered, 1);
        return { ...prev, [qId]: updated };
      }
      return prev;
    });
  };

  const handleArrangeChoice = (qId: string, chip: string) => {
    setArrangeAnswers((prev) => ({ ...prev, [qId]: [chip] }));
  };

  const handleResetArrange = (qId: string) => {
    setArrangeAnswers((prev) => ({ ...prev, [qId]: [] }));
  };

  const handleEssayChange = (qId: string, value: string) => {
    setEssayAnswers((prev) => ({ ...prev, [qId]: value }));
  };

  const handleToggleReference = (qId: string) => {
    const textEntered = essayAnswers[qId] && essayAnswers[qId].trim().length > 0;
    if (!textEntered && !unlockedReference[qId]) {
      alert('Em hãy viết câu trả lời trước khi xem đáp án tham khảo nhé.');
      return;
    }
    setUnlockedReference((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  const handleAudioRecorded = (qId: string, record: AudioRecordItem | null) => {
    setAudioRecords((prev) => {
      const next = { ...prev };
      if (record) {
        next[qId] = record;
      } else {
        delete next[qId];
      }
      return next;
    });
  };

  const handleAdditionalAudioRecorded = (slotId: string, record: AudioRecordItem | null) => {
    setAdditionalAudioSlots((prev) => {
      if (!record) return prev.filter((slot) => slot.id !== slotId);
      return prev.map((slot) => (slot.id === slotId ? { ...slot, record } : slot));
    });
  };

  const addAdditionalAudioSlot = () => {
    setAdditionalAudioSlots((prev) => [
      ...prev,
      { id: `additional-audio-${Date.now()}-${prev.length}` }
    ]);
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubError(null);

    if (!selectedExamId) {
      setSubError('Vui lòng chọn cấp bậc và bài học / đề thi trước khi bắt đầu.');
      return;
    }

    if (!studentName.trim()) {
      setSubError('Vui lòng nhập Họ và Tên của học sinh.');
      return;
    }
    if (!studentClass.trim()) {
      setSubError('Vui lòng nhập Tên Lớp học.');
      return;
    }

    if (currentExam.isHandwriting || currentExam.type === 'handwriting_submission') {
      if (!handwritingViewRef.current) {
        setSubError('Không thể mở phần nộp ảnh bài viết. Vui lòng tải lại trang và thử lại.');
        return;
      }

      setIsSubmitting(true);
      try {
        await handwritingViewRef.current.submit();
      } catch (err) {
        console.error('Handwriting submit error:', err);
        setSubError('Có lỗi xảy ra khi gửi ảnh bài viết. Vui lòng thử lại.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Warn before submitting with speaking / oral-translation items that have no
    // recording; otherwise the teacher receives the work with silently empty audio.
    // Skipped for the timed auto-submit, which must go through without a prompt.
    if (!timedSubmitTriggeredRef.current) {
      const missingAudioCount =
        currentExam.speakingQuestions.filter((q) => !audioRecords[q.id]).length +
        (currentExam.translationQuestions || []).filter(
          (q) =>
            (q.translationType === 'vi_to_zh_audio' || q.translationType === 'zh_to_vi_audio') &&
            !audioRecords[q.id]
        ).length;
      if (
        missingAudioCount > 0 &&
        !window.confirm(
          `Em còn ${missingAudioCount} câu nói / dịch nói CHƯA CÓ GHI ÂM.\n\n` +
            'Nếu nộp bây giờ, cô sẽ không nghe được phần nói của em. ' +
            'Lưu ý: tải lại trang sẽ làm mất các bản ghi âm đã thu.\n\n' +
            'Bấm "Huỷ" để quay lại ghi âm, hoặc "OK" để vẫn nộp bài.'
        )
      ) {
        return;
      }
    }

    setIsSubmitting(true);

    try {
      let correctCount = 0;
      let wrongCount = 0;
      let notDoneCount = 0;
      const wrongDetails: string[] = [];
      const answerSnapshot: AnswerSnapshotItem[] = [];
      const addAnswerSnapshot = (item: AnswerSnapshotItem) => answerSnapshot.push(item);

      // 1. Grade MC Questions
      currentExam.mcQuestions.forEach((q, idx) => {
        const userAns = mcAnswers[q.id];
        const isUnanswered = userAns === undefined;
        const isCorrect = !isUnanswered && userAns === q.answer;
        addAnswerSnapshot({
          id: q.id,
          section: 'Trắc nghiệm',
          number: idx + 1,
          prompt: q.prompt,
          userAnswer: answerTextForQuestion(q, userAns),
          correctAnswer: answerTextForQuestion(q, q.answer),
          status: isUnanswered ? 'unanswered' : (isCorrect ? 'correct' : 'wrong')
        });
        if (userAns === undefined) {
          notDoneCount++;
        } else if (userAns === q.answer) {
          correctCount++;
        } else {
          wrongCount++;
          const userOptionText = q.options ? q.options[userAns] : `Đáp án ${userAns}`;
          const correctOptionText = q.options ? q.options[q.answer as number] : `Đáp án ${q.answer}`;
          wrongDetails.push(`[TN Câu ${idx + 1}: "${q.prompt}"]: Bạn chọn [${userOptionText}] — Đáp án đúng [${correctOptionText}]`);
        }
      });

      // 2. Grade Reading Passage Questions
      const readingEssayParts: string[] = [];
      if (currentExam.readingPassages) {
        currentExam.readingPassages.forEach((passage, pIdx) => {
          passage.questions.forEach((q, qIdx) => {
            if (q.type === 'fill' && !q.options) {
              const userAns = (fillAnswers[q.id] || '').trim().replace(/\s+/g, '');
              const validOptions = (q.acceptableAnswers || q.answer?.toString() || '')
                .split('|')
                .map((s) => s.trim().replace(/\s+/g, ''))
                .filter(Boolean);
              const isCorrect = Boolean(userAns) && validOptions.includes(userAns);
              addAnswerSnapshot({
                id: q.id,
                section: `Đọc hiểu · ${passage.title}`,
                number: qIdx + 1,
                prompt: q.prompt,
                userAnswer: userAns,
                correctAnswer: validOptions[0] || q.answer?.toString() || '',
                status: !userAns ? 'unanswered' : (isCorrect ? 'correct' : 'wrong')
              });
              if (!userAns) {
                notDoneCount++;
              } else if (isCorrect) {
                correctCount++;
              } else {
                wrongCount++;
                wrongDetails.push(`[Đọc hiểu ${passage.title} - C${qIdx + 1}: "${q.prompt}"]: Bạn nhập [${userAns}] — Đáp án đúng [${validOptions[0] || q.answer}]`);
              }
              return;
            }
            if (!q.options || q.options.length === 0) {
              const ans = essayAnswers[q.id] || '(Chưa làm)';
              readingEssayParts.push(`【${q.prompt}】\nBài làm: ${ans}`);
              addAnswerSnapshot({
                id: q.id,
                section: `Đọc hiểu · ${passage.title}`,
                number: qIdx + 1,
                prompt: q.prompt,
                userAnswer: ans === '(Chưa làm)' ? '' : ans,
                correctAnswer: q.suggestedAnswer || q.acceptableAnswers || '',
                status: 'manual',
                maxScore: getQuestionMaxScore(q)
              });
              return;
            }

            const userAns = mcAnswers[q.id];
            addAnswerSnapshot({
              id: q.id,
              section: `Đọc hiểu · ${passage.title}`,
              number: qIdx + 1,
              prompt: q.prompt,
              userAnswer: answerTextForQuestion(q, userAns),
              correctAnswer: answerTextForQuestion(q, q.answer),
              status: userAns === undefined ? 'unanswered' : (userAns === q.answer ? 'correct' : 'wrong')
            });
            if (userAns === undefined) {
              notDoneCount++;
            } else if (userAns === q.answer) {
              correctCount++;
            } else {
              wrongCount++;
              const userOptionText = q.options ? q.options[userAns] : `Đáp án ${userAns}`;
              const correctOptionText = q.options ? q.options[q.answer as number] : `Đáp án ${q.answer}`;
              wrongDetails.push(`[Đọc hiểu ${passage.title} - C${qIdx + 1}: "${q.prompt}"]: Bạn chọn [${userOptionText}] — Đáp án đúng [${correctOptionText}]`);
            }
          });
        });
      }

      // 3. Grade Fill Questions
      if (currentExam.fillQuestions) {
        currentExam.fillQuestions.forEach((q, idx) => {
          const userAns = (fillAnswers[q.id] || '').trim().replace(/\s+/g, '');
          const validOptions = (q.acceptableAnswers || '')
            .split('|')
            .map((s) => s.trim().replace(/\s+/g, ''))
            .filter(Boolean);
          const isCorrect = Boolean(userAns) && validOptions.includes(userAns);
          addAnswerSnapshot({
            id: q.id,
            section: 'Điền từ',
            number: idx + 1,
            prompt: q.prompt,
            userAnswer: userAns,
            correctAnswer: validOptions[0] || q.acceptableAnswers || '',
            status: !userAns ? 'unanswered' : (isCorrect ? 'correct' : 'wrong')
          });
          if (!userAns) {
            notDoneCount++;
          } else {
            const validOptions = (q.acceptableAnswers || '')
              .split('|')
              .map((s) => s.trim().replace(/\s+/g, ''));

            if (validOptions.includes(userAns)) {
              correctCount++;
            } else {
              wrongCount++;
              wrongDetails.push(`[Điền từ Câu ${idx + 1}: "${q.prompt}"]: Bạn nhập [${userAns || 'Để trống'}] — Đáp án đúng [${validOptions[0] || q.acceptableAnswers}]`);
            }
          }
        });
      }

      // 4. Grade Sentence Arrangement Questions
      if (currentExam.arrangeQuestions) {
        currentExam.arrangeQuestions.forEach((q, idx) => {
          const userOrdered = arrangeAnswers[q.id] || [];
          const userSentence = userOrdered.join('').trim().replace(/\s+/g, '');
          const validOptions = (q.acceptableAnswers || '')
            .split('|')
            .map((s) => s.trim().replace(/\s+/g, ''))
            .filter(Boolean);
          const isCorrect = Boolean(userSentence) && validOptions.includes(userSentence);
          addAnswerSnapshot({
            id: q.id,
            section: 'Sắp xếp câu',
            number: idx + 1,
            prompt: q.prompt,
            userAnswer: userSentence,
            correctAnswer: validOptions[0] || q.acceptableAnswers || '',
            status: !userSentence ? 'unanswered' : (isCorrect ? 'correct' : 'wrong')
          });
          if (userOrdered.length === 0) {
            notDoneCount++;
          } else {
            const validOptions = (q.acceptableAnswers || '')
              .split('|')
              .map((s) => s.trim().replace(/\s+/g, ''));

            if (validOptions.includes(userSentence)) {
              correctCount++;
            } else {
              wrongCount++;
              wrongDetails.push(`[Sắp xếp Câu ${idx + 1}: "${q.prompt}"]: Bạn xếp [${userSentence || 'Để trống'}] — Đáp án đúng [${validOptions[0] || q.acceptableAnswers}]`);
            }
          }
        });
      }

      // 5. Grade Listening Questions (Nghe tích trắc nghiệm / Nghe chọn đúng sai / Nghe điền tự luận)
      if (currentExam.listeningQuestions) {
        listeningQuestionItems.forEach((q, idx) => {
          if (q.type === 'listening_fill' || q.type === 'listening_fill_in_blank') {
            const userText = (fillAnswers[q.id] || '').trim();
            const acceptableList = (q.acceptableAnswers || (typeof q.answer === 'string' ? q.answer : q.suggestedAnswer) || '')
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean);
            const cleanUser = userText.toLowerCase().replace(/\s+/g, '');
            const requiredText = q.answerContains?.toLowerCase().replace(/\s+/g, '');
            const isCorrect = Boolean(userText) && (requiredText
              ? cleanUser.includes(requiredText)
              : acceptableList.some((answer) => answer.toLowerCase().replace(/\s+/g, '') === cleanUser));
            addAnswerSnapshot({
              id: q.id,
              section: 'Bài nghe',
              number: idx + 1,
              prompt: q.prompt,
              userAnswer: userText,
              correctAnswer: acceptableList[0] || q.acceptableAnswers || q.answer?.toString() || '',
              status: !userText ? 'unanswered' : (isCorrect || acceptableList.length === 0 ? 'correct' : 'wrong')
            });
            if (!userText) {
              notDoneCount++;
            } else {
              const acceptableList = (q.acceptableAnswers || (typeof q.answer === 'string' ? q.answer : q.suggestedAnswer) || '')
                .split('|')
                .map((s) => s.trim().toLowerCase().replace(/\s+/g, ''))
                .filter(Boolean);
              const cleanUser = userText.toLowerCase().replace(/\s+/g, '');
              if (requiredText ? cleanUser.includes(requiredText) : acceptableList.includes(cleanUser)) {
                correctCount++;
              } else if (acceptableList.length > 0) {
                wrongCount++;
                wrongDetails.push(
                  `[Bài nghe điền C${idx + 1}: "${q.prompt}"]: Bạn điền [${userText}] — Đáp án đúng [${
                    q.acceptableAnswers || q.answer || q.suggestedAnswer
                  }]`
                );
              } else {
                correctCount++;
              }
            }
          } else {
            const userAns = mcAnswers[q.id];
            addAnswerSnapshot({
              id: q.id,
              section: 'Bài nghe',
              number: idx + 1,
              prompt: q.prompt,
              userAnswer: answerTextForQuestion(q, userAns),
              correctAnswer: answerTextForQuestion(q, q.answer),
              status: userAns === undefined ? 'unanswered' : (userAns === q.answer ? 'correct' : 'wrong')
            });
            if (userAns === undefined) {
              notDoneCount++;
            } else if (userAns === q.answer) {
              correctCount++;
            } else {
              wrongCount++;
              const opts = q.options || [];
              const userOptionText = opts[userAns] !== undefined ? opts[userAns] : `Đáp án ${userAns}`;
              const correctOptionText = opts[q.answer as number] !== undefined ? opts[q.answer as number] : `Đáp án ${q.answer}`;
              wrongDetails.push(`[Bài nghe C${idx + 1}: "${q.prompt}"]: Bạn chọn [${userOptionText}] — Đáp án đúng [${correctOptionText}]`);
            }
          }
        });
      }

      const structuredGrade = gradeStructuredSections(currentExam.sections, structuredAnswers);
      correctCount += structuredGrade.correct;
      wrongCount += structuredGrade.wrong;
      notDoneCount += structuredGrade.notDone;
      wrongDetails.push(...structuredGrade.wrongDetails);
      answerSnapshot.push(...structuredGrade.answerDetails);

      let totalMc =
        currentExam.mcQuestions.length +
        (currentExam.fillQuestions?.length || 0) +
        (currentExam.arrangeQuestions?.length || 0) +
        listeningQuestionItems.length;
      totalMc += structuredGrade.total;

      if (currentExam.readingPassages) {
        currentExam.readingPassages.forEach(p => {
          totalMc += p.questions.filter((q) => (q.options && q.options.length > 0) || q.type === 'fill').length;
        });
      }

      const doneMc = totalMc - notDoneCount;
      const percent = totalMc > 0 ? Math.round((correctCount / totalMc) * 100) : 100;

      // Format Essay & Text Translation Answers
      const essayParts = [
        ...readingEssayParts,
        ...currentExam.essayQuestions.map((q) => {
          const ans = essayAnswers[q.id] || '(Chưa làm)';
          const isErrorCorrection = q.type === 'error_correction';
          const answerText = isErrorCorrection ? formatErrorCorrectionAnswer(essayAnswers[q.id]) : ans;
          const expectedErrorCorrection = q.errorCorrection?.sentenceIsCorrect === true
            ? 'Đúng'
            : q.errorCorrection?.sentenceIsCorrect === false
              ? `Sai — Sửa: ${q.suggestedAnswer || ''}`
              : q.suggestedAnswer || '';
          answerSnapshot.push({
            id: q.id,
            section: 'Tự luận',
            prompt: q.prompt,
            userAnswer: answerText,
            correctAnswer: isErrorCorrection ? expectedErrorCorrection : q.suggestedAnswer || q.acceptableAnswers || '',
            status: 'manual',
            maxScore: getQuestionMaxScore(q)
          });
          return `【${q.prompt}】\nBài làm: ${answerText || '(Chưa làm)'}`;
        })
      ];

      if (currentExam.translationQuestions) {
        currentExam.translationQuestions.forEach((q, idx) => {
          if (q.translationType === 'vi_to_zh_text' || q.translationType === 'zh_to_vi_text') {
            const ans = essayAnswers[q.id] || '(Chưa làm)';
            answerSnapshot.push({
              id: q.id,
              section: q.translationType === 'vi_to_zh_text' ? 'Dịch viết' : 'Dịch Hán - Việt',
              prompt: q.prompt,
              userAnswer: ans === '(Chưa làm)' ? '' : ans,
              correctAnswer: q.suggestedAnswer || q.acceptableAnswers || '',
              status: 'manual',
              maxScore: getQuestionMaxScore(q)
            });
            const label =
              q.translationType === 'vi_to_zh_text'
                ? `[Dịch TV -> Hán] ${q.prompt}`
                : `[Dịch Hán -> TV] ${q.prompt}`;
            essayParts.push(`【${label}】\nBài làm: ${ans}`);
          }
        });
      }

      const essayFormatted = essayParts.join('\n\n');

      // Package Audio Recordings (Speaking + Translation Audio)
      const audioList: AudioRecordItem[] = [];
      currentExam.speakingQuestions.forEach((q, idx) => {
        const rec = audioRecords[q.id];
        answerSnapshot.push({
          id: q.id,
          section: q.taskGroupTitle || 'Luyện nói',
          prompt: q.prompt,
          userAnswer: rec ? 'Đã ghi âm' : '',
          correctAnswer: q.referenceAnswers?.[0] || q.suggestedAnswer || '',
          status: 'manual',
          maxScore: getQuestionMaxScore(q)
        });
        if (rec) {
          audioList.push({
            label: `Câu ${idx + 1}: ${q.prompt}`,
            data: rec.data,
            mime: rec.mime,
            questionId: q.id,
            taskGroup: q.taskGroup
          });
        }
      });

      if (currentExam.translationQuestions) {
        currentExam.translationQuestions.forEach((q, idx) => {
          if (q.translationType === 'vi_to_zh_audio' || q.translationType === 'zh_to_vi_audio') {
            const rec = audioRecords[q.id];
            answerSnapshot.push({
              id: q.id,
              section: q.taskGroupTitle || 'Dịch nói',
              prompt: q.prompt,
              userAnswer: rec ? 'Đã ghi âm' : '',
              correctAnswer: q.referenceAnswers?.[0] || q.suggestedAnswer || '',
              status: 'manual',
              maxScore: getQuestionMaxScore(q)
            });
            if (rec) {
              audioList.push({
                label: `Câu ${idx + 1}: ${getTranslationPromptText(q.prompt)}`,
                data: rec.data,
                mime: rec.mime,
                questionId: q.id,
                taskGroup: q.taskGroup
              });
            }
          }
        });
      }

      additionalAudioSlots.forEach((slot, index) => {
        if (slot.record) {
          audioList.push({
            label: slot.record.label || `File ghi âm bổ sung ${index + 1}`,
            data: slot.record.data,
            mime: slot.record.mime,
            questionId: slot.record.questionId,
            taskGroup: slot.record.taskGroup
          });
        }
      });

      const fullTimeStr = new Date().toLocaleString('vi-VN');

      const res = await submitToGas({
        submissionId,
        time: fullTimeStr,
        name: studentName.trim(),
        class: studentClass.trim(),
        lesson: currentExam.title,
        correct: correctCount,
        done: doneMc,
        total: totalMc,
        percent: percent,
        wrongCount: wrongCount,
        notDone: notDoneCount,
        wrong: wrongDetails.join(' | ') || 'Không có câu sai',
        answerSnapshot: JSON.stringify(answerSnapshot),
        essays: essayFormatted || 'Không làm phần tự luận',
        audios: audioList
      });

      if (res.ok && res.id) {
        setSubmittedId(res.id);
        clearDraft();
      } else {
        setSubError(res.error || 'Nộp bài không thành công. Vui lòng thử lại.');
      }
    } catch (err: any) {
      console.error('Submit error:', err);
      setSubError('Có lỗi xảy ra khi gửi dữ liệu bài làm.');
    } finally {
      setIsSubmitting(false);
    }
  };

  timedSubmitRef.current = () => {
    void handleSubmit({ preventDefault: () => undefined } as React.FormEvent);
  };

  useEffect(() => {
    if (!isTimedExam || !canStartTimedExam || !timeLimitStartedAt || submittedId) {
      setRemainingSeconds(null);
      return;
    }

    const startedAt = timeLimitStartedAt;
    const deadline = startedAt + timeLimitMinutes * 60 * 1000;
    const updateTimer = () => {
      const nextSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemainingSeconds(nextSeconds);
      if (nextSeconds === 0 && !timedSubmitTriggeredRef.current && timedSubmitRef.current) {
        timedSubmitTriggeredRef.current = true;
        setAutoSubmitted(true);
        timedSubmitRef.current();
      }
    };

    updateTimer();
    const timerId = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timerId);
  }, [
    canStartTimedExam,
    currentExam.id,
    isTimedExam,
    selectedExamGroupLabel,
    selectedExamId,
    studentClass,
    studentName,
    submissionId,
    submittedId,
    timeLimitMinutes,
    timeLimitStartedAt
  ]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const renderListeningAnswer = (question: Question) => {
    const isFillType = question.type === 'listening_fill' || question.type === 'listening_fill_in_blank';

    if (isFillType) {
      return (
        <div className="pt-2">
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Nhập câu trả lời / từ điền tự luận:
          </label>
          <input
            type="text"
            value={fillAnswers[question.id] || ''}
            onChange={(e) => handleFillChange(question.id, e.target.value)}
            placeholder="Gõ đáp án của bạn vào đây..."
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm bg-white text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 shadow-2xs font-medium"
          />
        </div>
      );
    }

    if (!question.options) return null;

    return (
      <div className={question.options.length === 2 ? 'grid grid-cols-2 gap-2 pt-1' : 'grid grid-cols-1 gap-2 pt-1'}>
        {(shuffledChoiceOptions.get(question.id) || question.options.map((text, originalIndex) => ({ text, originalIndex }))).map(({ text: option, originalIndex }) => {
          const isSelected = mcAnswers[question.id] === originalIndex;
          return (
            <button
              type="button"
              key={originalIndex}
              onClick={() => handleMcSelect(question.id, originalIndex)}
              className={`text-left text-sm p-3 rounded-lg border transition cursor-pointer flex items-center gap-2.5 ${
                isSelected
                  ? 'bg-indigo-50 border-indigo-500 text-indigo-950 font-bold ring-1 ring-indigo-500'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 text-[10px] font-bold ${
                  isSelected ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300'
                }`}
              >
                {isSelected ? '✓' : ''}
              </span>
              <span>{option}</span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1600px] space-y-6">
      {/* Banner / Header */}
      {isExamContentVisible && (
        <div className="bg-gradient-to-r from-teal-700 via-teal-600 to-emerald-700 text-white rounded-2xl p-6 shadow-md relative overflow-hidden">
          <div className="relative z-10">
            <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-semibold text-emerald-100 mb-3">
              <BookOpen className="w-3.5 h-3.5" /> Hệ Thống Luyện Thi & Ôn Tập HSK Tương Tác
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{currentExam.title}</h2>
            {currentExam.description && <p className="text-teal-100 text-sm mt-1 max-w-2xl">{currentExam.description}</p>}
          </div>
        </div>
      )}

      {isExamContentVisible && isTimedExam && !submittedId && (
        <div className={`sticky top-28 z-40 rounded-xl border p-3.5 shadow-md flex flex-wrap items-center justify-between gap-3 sm:top-20 ${
          remainingSeconds !== null && remainingSeconds <= 60
            ? 'bg-rose-50 border-rose-300 text-rose-950'
            : 'bg-amber-50 border-amber-300 text-amber-950'
        }`}>
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 shrink-0" />
            <div>
              <p className="font-bold text-sm">Thời gian làm bài: {timeLimitMinutes} phút</p>
              <p className="text-xs opacity-80">
                {autoSubmitted
                  ? 'Đã hết giờ, hệ thống đang tự động nộp bài.'
                  : remainingSeconds === null
                    ? 'Đồng hồ bắt đầu khi em điền đủ họ tên, lớp và mở bài.'
                    : 'Bài sẽ tự động nộp khi đồng hồ về 00:00.'}
              </p>
            </div>
          </div>
          {remainingSeconds !== null && (
            <span className="font-mono text-2xl font-black tracking-wider" aria-label="Thời gian còn lại">
              {formatRemainingTime(remainingSeconds)}
            </span>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Student Information Box */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <User className="w-5 h-5 text-teal-600" />
            <h3 className="font-bold text-slate-800 text-lg">Thông Tin Học Sinh</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Họ và tên <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Ví dụ: Nguyễn Văn An"
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lớp học <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={studentClass}
                onChange={(e) => setStudentClass(e.target.value)}
                placeholder="Ví dụ: HSK3-T24"
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition"
              />
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    1. Chọn cấp bậc / nhóm bài <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={selectedExamGroupLabel}
                    onChange={(e) => handleSelectExamGroup(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition font-semibold text-slate-800"
                  >
                    <option value="">Chọn cấp bậc / nhóm bài</option>
                    {examGroups.map((group) => (
                      <option key={group.label} value={group.label}>
                        {group.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    2. Chọn bài học / Đề thi <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={selectedExamId}
                    onChange={(e) => handleSelectExam(e.target.value)}
                    disabled={!selectedExamGroupLabel}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition font-medium text-slate-800"
                  >
                    <option value="">Chọn bài học / đề thi</option>
                    {examsInSelectedGroup.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedExamId && (currentExam.isHandwriting ||
                currentExam.type === 'handwriting_submission' ||
                (currentExam.handwritingQuestions && currentExam.handwritingQuestions.length > 0)) && (
                <div className="p-2.5 bg-teal-50 border border-teal-200 rounded-lg flex items-center justify-between text-xs text-teal-900 font-medium">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Pencil className="w-4 h-4 text-teal-600 shrink-0" />
                    Đang chọn bài tập Nộp ảnh bài viết / Chép từ mới
                  </span>
                  <span className="text-[10px] bg-teal-600 text-white px-2 py-0.5 rounded-md font-bold uppercase tracking-wider">
                    Chụp Ảnh Nộp
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {selectedExamId ? (
          <>
        {/* SECTION 0: VOCABULARY LEARNING SHEET & LOCK SYSTEM */}
        {(!isTimedExam || hasRequiredStudentInfo) && hasVocabList && (
          <div className="bg-white rounded-xl border border-teal-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-teal-100 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-teal-600" />
                <h3 className="font-bold text-slate-800 text-lg">
                  Bảng Từ Vựng Trọng Tâm ({currentExam.vocabList?.length} từ)
                </h3>
              </div>
              {isVocabDone && (
                <span className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5 text-amber-700" /> Đã ẩn vĩnh viễn trong lúc làm bài
                </span>
              )}
            </div>

            {!isVocabDone && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-teal-50 text-teal-900 border-b border-slate-200 font-bold">
                    <tr>
                      <th className="p-2.5">Hán tự</th>
                      <th className="p-2.5">Pinyin</th>
                      <th className="p-2.5">Loại từ</th>
                      <th className="p-2.5">Nghĩa Tiếng Việt</th>
                      <th className="p-2.5 text-center">Phát âm</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 bg-white">
                    {currentExam.vocabList?.map((vocab, idx) => (
                      <tr key={idx} className="hover:bg-teal-50/40 transition">
                        <td className="p-2.5 font-bold text-teal-700 text-base">{vocab.hanzi}</td>
                        <td className="p-2.5 font-mono text-indigo-600">{vocab.pinyin}</td>
                        <td className="p-2.5 text-slate-500">{vocab.type || 'Từ'}</td>
                        <td className="p-2.5 font-medium">{vocab.meaning}</td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => speakText(vocab.hanzi)}
                            title="Nghe đọc từ vựng"
                            className="p-1.5 rounded-full hover:bg-teal-100 text-teal-700 transition cursor-pointer"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!isVocabDone ? (
              <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 text-center space-y-3">
                <div className="flex items-center justify-center gap-2 text-teal-900 font-bold text-sm">
                  <Lock className="w-4 h-4 text-teal-700" />
                  <span>
                    Học thuộc bảng từ vựng ở trên. Khi sẵn sàng, bấm nút bên dưới để mở bài tập!
                  </span>
                </div>
                <p className="text-xs text-slate-600 max-w-xl mx-auto">
                  Lưu ý: Sau khi bấm nút, bảng từ vựng sẽ ẩn vĩnh viễn để em tự kiểm tra trí nhớ bằng cách làm bài tập (không thể xem lại trong lúc làm bài).
                </p>
                <button
                  type="button"
                  onClick={handleUnlockExam}
                  className="inline-flex items-center gap-2 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-bold text-sm px-6 py-3 rounded-xl shadow-sm transition cursor-pointer"
                >
                  <Check className="w-4 h-4" /> Đã Học Xong — Bắt Đầu Làm Bài
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-emerald-800 text-xs font-semibold">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Bảng từ vựng đã ẩn vĩnh viễn. Em hãy hoàn thành bài tập bằng trí nhớ nhé! (Không thể mở lại trong lúc làm bài)
                </span>
              </div>
            )}
          </div>
        )}

        <div className={`grid items-start gap-5 ${isExamLayoutVisible ? 'lg:grid-cols-[minmax(0,1fr)_280px]' : ''}`}>

          <div className="min-w-0">
        {/* EXERCISES CONTAINER - LOCKED WHEN VOCAB IS NOT DONE */}
        {isTimedExam && !hasRequiredStudentInfo ? (
          <div className="p-8 text-center bg-amber-50 border border-amber-300 rounded-2xl text-amber-950 space-y-2">
            <Clock className="w-8 h-8 text-amber-700 mx-auto" />
            <p className="font-bold text-base">Vui lòng nhập đủ họ tên và lớp học để mở bài</p>
            <p className="text-sm text-amber-900/80">Đồng hồ chưa bắt đầu. Sau khi đủ thông tin, bạn sẽ thấy nút Bắt đầu.</p>
          </div>
        ) : !isVocabDone ? (
          <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl text-slate-500 space-y-2">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="font-bold text-slate-700 text-base">Toàn bộ câu hỏi bài tập đang tạm khóa</p>
            <p className="text-xs text-slate-500">
              Vui lòng xem kỹ bảng từ vựng ở trên và bấm nút "Đã học xong" để mở bài tập.
            </p>
          </div>
        ) : isTimedExam && !timeLimitStartedAt ? (
          <div className="p-8 text-center bg-amber-50 border border-amber-300 rounded-2xl text-amber-950 space-y-4">
            <Clock className="w-8 h-8 text-amber-700 mx-auto" />
            <div className="space-y-1">
              <p className="font-bold text-base">Thông tin đã đủ, sẵn sàng bắt đầu bài thi?</p>
              <p className="text-sm text-amber-900/80">Sau khi bấm Bắt đầu, đề thi sẽ hiện ra và đồng hồ {timeLimitMinutes} phút sẽ chạy.</p>
            </div>
            <button
              type="button"
              onClick={handleStartTimedExam}
              className="inline-flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white font-bold text-base px-8 py-3 rounded-xl shadow-md transition cursor-pointer"
            >
              <ArrowRight className="w-5 h-5" /> Bắt đầu
            </button>
          </div>
        ) : currentExam.isHandwriting || currentExam.type === 'handwriting_submission' ? (
          <div className="space-y-6 animate-in fade-in duration-300">
            <HandwritingExerciseView
              ref={handwritingViewRef}
              exercise={{
                id: currentExam.id,
                type: 'handwriting_submission',
                title: currentExam.title,
                instruction: currentExam.instruction,
                referenceImages: currentExam.referenceImages || [],
                createdAt: new Date().toISOString(),
                level: currentExam.level,
                description: currentExam.description
              }}
              studentName={studentName}
              studentClass={studentClass}
              onSubmissionComplete={(sub) => {
                setSubmittedId(sub.id);
              }}
            />
          </div>
        ) : (
          <div className={isStructuredHsk2Lesson ? 'flex flex-col gap-6 animate-in fade-in duration-300' : 'space-y-6 animate-in fade-in duration-300'}>
            {hasExamPinyin && !isStructuredHsk2Lesson && (
              <div className={`sticky z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/95 px-4 py-3 shadow-md backdrop-blur ${
                isTimedExam && !submittedId ? 'top-48 sm:top-40' : 'top-28 sm:top-20'
              }`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-indigo-900">
                  <span>Pinyin toàn bài đang {showStructuredPinyin ? 'hiện' : 'ẩn'}</span>
                  {isTimedExam && !submittedId && (
                    <span className="inline-flex items-center gap-1.5 text-amber-900" aria-label={`Thời lượng ${timeLimitMinutes} phút`}>
                      <Clock className="h-4 w-4" />
                      <span>Thời lượng: {timeLimitMinutes} phút</span>
                      {remainingSeconds !== null && (
                        <span aria-live="polite">· Còn {formatRemainingTime(remainingSeconds)}</span>
                      )}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-pressed={showStructuredPinyin}
                  onClick={() => setShowStructuredPinyin((value) => !value)}
                  className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-bold text-indigo-800 transition hover:bg-indigo-100"
                >
                  {showStructuredPinyin ? 'Ẩn Pinyin' : 'Hiện Pinyin'}
                </button>
              </div>
            )}
            {/* RENDER CUSTOM / IMPORTED LESSON SECTIONS (Matching, Dictation, Paragraph Order, Picture Writing, etc.) */}
            {currentExam.sections && currentExam.sections.length > 0 && (
              <div className="space-y-6">
                {currentExam.sections.map((sec) => {
                  const audioItems = sec.items.filter((item) => {
                    const data = item.data || {};
                    return [data.audio, data.audioUrl, data.audioPromptUrl]
                      .some((value) => typeof value === 'string' && value.trim());
                  });
                  const sharedAudioItem = audioItems.length === 1 && sec.items.length > 1
                    ? audioItems[0]
                    : undefined;

                  return (
                  <div key={sec.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
                    <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                      <Layers className="w-5 h-5 text-indigo-600" />
                      <h3 className="font-bold text-slate-800 text-lg">{sec.title}</h3>
                    </div>
                    {sharedAudioItem && (
                      <StructuredBlockAudio
                        item={sharedAudioItem}
                        attemptId={submissionId}
                        studentMode
                        audioPlayCounts={listeningPlayCounts}
                        audioScope={structuredAudioScope}
                        onAudioAttempt={handleStructuredAudioAttempt}
                        sticky
                        stickyBelowTimer={isTimedExam && !submittedId}
                      />
                    )}
                    <div className="space-y-6">
                      {sec.items.map((item) => (
                        <div id={isStructuredExerciseItem(item) ? undefined : getQuestionAnchor(item.id)} key={item.id} className="scroll-mt-32">
                          <ExerciseRenderer
                            item={item}
                            answers={structuredAnswers}
                            studentMode
                            showPinyinOverride={hasExamPinyin ? showStructuredPinyin && !isStructuredHsk2Lesson : undefined}
                            audioPlayCounts={listeningPlayCounts}
                            audioScope={structuredAudioScope}
                            onAudioAttempt={handleStructuredAudioAttempt}
                            hideBlockAudio={item.id === sharedAudioItem?.id}
                            onAnswerChange={(key, answer) => {
                              setStructuredAnswers((current) => ({ ...current, [key]: answer }));
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {/* SECTION 1: MULTIPLE CHOICE */}
            {currentExam.mcQuestions.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-teal-100 text-teal-700 font-bold flex items-center justify-center text-sm">
                      1
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">Phần Trắc Nghiệm</h3>
                  </div>
                  <span className="text-xs font-medium bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full">
                    {Object.keys(mcAnswers).length}/{currentExam.mcQuestions.length} đã chọn
                  </span>
                </div>

                <div className="space-y-6">
                  {getTaskQuestionGroups(currentExam.mcQuestions).map((mcGroup, mcGroupIdx) => (
                  <div key={mcGroup.key} className="space-y-4">
                  {mcGroup.title && <TaskGroupHeading index={mcGroupIdx} group={mcGroup} tone="teal" />}
                  {isMatchingGroup(mcGroup.questions) ? (
                    <MatchingBoard
                      questions={mcGroup.questions}
                      answers={mcAnswers}
                      onAssign={handleMcSelect}
                      onClear={handleMcClear}
                      getAnchorId={getQuestionAnchor}
                    />
                  ) : mcGroup.questions.map((q, groupQuestionIdx) => {
                    const idx = mcGroup.title ? groupQuestionIdx : currentExam.mcQuestions.indexOf(q);
                    return (
                    <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                      {q.type && !['mc', 'multiple_choice', 'flashcard', 'vocab', 'fill', 'fill_in_blank', 'arrange', 'ordering', 'matching', 'dictation', 'paragraph_order', 'picture_writing', 'speaking_record', 'listening_multiple_choice', 'listening_true_false', 'listening', 'listening_mc', 'listening_tf', 'reading', 'passage', 'essay', 'writing', 'speaking', 'pronunciation', 'translation', 'translate', 'translate_vi_zh'].includes(q.type) && (
                        <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 font-mono flex items-center justify-between">
                          <span>Unsupported Exercise Type: <strong>{q.type}</strong></span>
                          <span className="text-[10px] text-amber-700 font-sans italic">Item này được giữ lại đầy đủ</span>
                        </div>
                      )}
                      <div className="flex items-start gap-2">
                        <div className="flex items-start gap-2">
                          <span className="font-bold text-teal-600 text-sm mt-0.5">Câu {idx + 1}:</span>
                          <div>
                            <p className="text-sm font-semibold text-slate-800">{q.prompt}</p>
                          </div>
                        </div>
                      </div>
                      <QuestionImage question={q} label={`câu ${idx + 1}`} />

                      {q.options && (
                        <div className={getOptionGridClass(q.options)}>
                          {(shuffledChoiceOptions.get(q.id) || q.options.map((text, originalIndex) => ({ text, originalIndex }))).map(({ text: opt, originalIndex }) => {
                            const isSelected = mcAnswers[q.id] === originalIndex;
                            return (
                              <button
                                type="button"
                                key={originalIndex}
                                onClick={() => handleMcSelect(q.id, originalIndex)}
                                className={`text-left text-sm p-3 rounded-lg border transition cursor-pointer flex items-center gap-2.5 ${
                                  isSelected
                                    ? 'bg-teal-50 border-teal-500 text-teal-900 font-medium ring-1 ring-teal-500'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 text-[10px] font-bold ${
                                    isSelected ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300'
                                  }`}
                                >
                                  {isSelected ? '✓' : ''}
                                </span>
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    );
                  })}
                  </div>
                  ))}
                </div>
              </div>
            )}

            {/* SECTION 2: FILL IN BLANKS */}
            {currentExam.fillQuestions && currentExam.fillQuestions.length > 0 && (
              <div style={{ order: isHsk2Bai1 ? 20 : isHsk2Bai2 || isHsk2Bai3 ? 21 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-sm">
                      {isHsk2Bai1 ? 'IV' : isHsk2Bai2 || isHsk2Bai3 ? 'II' : '2'}
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">{isHsk2Bai1 ? '写作 · Bài 1: Hoàn thành câu' : isHsk2Bai2 || isHsk2Bai3 ? '阅读 · Bài 3: 选词填空 (Chọn từ điền vào chỗ trống)' : 'Điền Từ Vào Chỗ Trống & Ngữ Pháp'}</h3>
                  </div>
                  <span className="text-xs font-medium bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full">
                    {Object.keys(fillAnswers).length}/{currentExam.fillQuestions.length} đã làm
                  </span>
                </div>

                <div className="space-y-6">
                  {groupedFillQuestions.map((group, groupIdx) => (
                    <div key={group.key} className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/30 p-4">
                      <div className="flex items-center justify-between gap-3 border-b border-emerald-200 pb-3">
                        <h4 className="text-base font-extrabold text-emerald-950">
                          Bài {groupIdx + 1}{group.title ? ` · ${group.title}` : ''}
                        </h4>
                        <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-emerald-800">
                          {group.questions.length} câu
                        </span>
                      </div>

                      {/* Prominent Word Bank Display */}
                      {isStructuredHsk2Lesson && group.wordBank && group.wordBank.length > 0 && (
                        <GivenWordBank words={group.wordBank} label="Điền từ cho sẵn vào chỗ trống (Chọn từ thích hợp để điền vào câu):" />
                      )}
                      {!isStructuredHsk2Lesson && group.wordBank && group.wordBank.length > 0 && (
                        <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300/80 rounded-xl p-4 shadow-xs space-y-2">
                          <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs uppercase tracking-wider">
                            <Sparkles className="w-4 h-4 text-emerald-600" />
                            <span>{group.title ? `${group.title} · ` : ''}Bảng từ cho sẵn (Chọn từ thích hợp để điền vào câu):</span>
                          </div>
                          <div className="flex flex-wrap gap-2.5 pt-1">
                            {group.wordBank.map((word, wIdx) => (
                              <span
                                key={wIdx}
                                className="px-3.5 py-1.5 bg-white border border-emerald-300 text-emerald-950 font-bold text-base rounded-lg shadow-2xs font-mono hover:scale-105 transition transform cursor-default"
                              >
                                {word}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Questions list with RESET index for Tier 2 */}
                      <div className="space-y-3">
                        {group.questions.map((q, qIdx) => (
                          <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <div>
                              <p className="text-sm font-semibold text-slate-800">
                                Câu {qIdx + 1}: {q.prompt}
                              </p>
                            </div>
                            <input
                              type="text"
                              value={fillAnswers[q.id] || ''}
                              onChange={(e) => handleFillChange(q.id, e.target.value)}
                              placeholder="Nhập câu trả lời bằng chữ Hán..."
                              className="w-full p-3 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none transition"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SECTION 3: INTERACTIVE SENTENCE ARRANGEMENT */}
            {currentExam.arrangeQuestions && currentExam.arrangeQuestions.length > 0 && (
              (() => {
                const isParagraphArrange = currentExam.level === 'HSK 5';
                return (
              <div style={{ order: isHsk2Bai1 ? 21 : isHsk2Bai2To8 ? 30 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-800 font-bold flex items-center justify-center text-sm">
                      {isHsk2Bai1 ? 'IV' : isHsk2Bai2To8 ? 'III' : '3'}
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">{isHsk2Bai1 ? '写作 · Bài 2: 把词语排成句子 (Sắp xếp từ thành câu)' : isHsk2Bai2To8 ? '写作 · Bài 1: 把词语排成句子 (Sắp xếp từ thành câu hoàn chỉnh)' : (isParagraphArrange ? 'Sắp Xếp Đoạn Văn' : 'Sắp Xếp Thẻ Từ Thành Câu')}</h3>
                  </div>
                  <span className="text-xs font-medium bg-blue-50 text-blue-800 px-2.5 py-1 rounded-full">
                    {Object.keys(arrangeAnswers).length}/{currentExam.arrangeQuestions.length} đã xếp
                  </span>
                </div>

                <div className="space-y-6">
                  {getTaskQuestionGroups(currentExam.arrangeQuestions).map((arrangeGroup, arrangeGroupIdx) => (
                  <div key={arrangeGroup.key} className="space-y-4">
                  {arrangeGroup.title && <TaskGroupHeading index={arrangeGroupIdx} group={arrangeGroup} tone="blue" />}
                  {arrangeGroup.questions.map((q, groupQuestionIdx) => {
                    const idx = arrangeGroup.title ? groupQuestionIdx : (currentExam.arrangeQuestions || []).indexOf(q);
                    const userOrdered = arrangeAnswers[q.id] || [];
                    const chips = shuffledArrangeChips.get(q.id) || q.wordChips || [];

                    // Track remaining available chips
                    const availableChips = [...chips];
                    userOrdered.forEach((item) => {
                      const foundIdx = availableChips.indexOf(item);
                      if (foundIdx !== -1) {
                        availableChips.splice(foundIdx, 1);
                      }
                    });

                    return (
                      <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <p className="text-sm font-semibold leading-6 text-slate-800 whitespace-pre-line">{q.prompt}</p>
                        <QuestionImage question={q} label={`câu ${idx + 1}`} />

                        {isParagraphArrange ? (
                          <div className="grid grid-cols-5 gap-2">
                            {chips.map((chip, cIdx) => {
                              const selected = userOrdered[0] === chip;
                              return (
                                <button
                                  type="button"
                                  key={cIdx}
                                  onClick={() => handleArrangeChoice(q.id, chip)}
                                  className={`rounded-lg border px-3 py-2 text-sm font-bold transition ${selected
                                    ? 'border-blue-600 bg-blue-600 text-white'
                                    : 'border-slate-300 bg-white text-slate-800 hover:border-blue-500 hover:bg-blue-50'
                                  }`}
                                >
                                  {chip}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <>

                        {/* Order display area */}
                        <div className="min-h-[52px] bg-white border-2 border-dashed border-blue-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
                          {userOrdered.length === 0 ? (
                            <span className="text-xs text-slate-400 italic">
                              Nhấp vào các thẻ từ bên dưới để xếp câu tại đây...
                            </span>
                          ) : (
                            userOrdered.map((chip, chipIdx) => (
                              <button
                                type="button"
                                key={chipIdx}
                                onClick={() => handleChipClick(q.id, chip, false, chipIdx)}
                                className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm px-3 py-1.5 rounded-lg shadow-xs transition cursor-pointer"
                              >
                                <span>{chip}</span>
                                <span className="text-[10px] bg-blue-800 text-blue-100 rounded-full w-4 h-4 flex items-center justify-center ml-0.5">
                                  ×
                                </span>
                              </button>
                            ))
                          )}
                        </div>

                        {/* Word Chips pool */}
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {availableChips.map((chip, cIdx) => (
                              <button
                                type="button"
                                key={cIdx}
                                onClick={() => handleChipClick(q.id, chip, true)}
                                className="bg-white border border-slate-300 hover:border-blue-500 hover:bg-blue-50 text-slate-800 font-semibold text-sm px-3 py-1.5 rounded-lg shadow-2xs transition cursor-pointer"
                              >
                                {chip}
                              </button>
                            ))}
                          </div>

                          {userOrdered.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleResetArrange(q.id)}
                              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 font-medium cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Xếp lại
                            </button>
                          )}
                        </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                  </div>
                  ))}
                </div>
              </div>
                );
              })()
            )}

            {/* SECTION: LISTENING EXERCISES */}
            {currentExam.listeningQuestions && currentExam.listeningQuestions.length > 0 && (
              <div style={{ order: isStructuredHsk2Lesson ? 10 : undefined }} className="bg-white rounded-xl border border-indigo-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-900 font-bold flex items-center justify-center text-sm">
                      {isStructuredHsk2Lesson ? 'I' : '🎧'}
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">{isStructuredHsk2Lesson ? '听力 · Nghe' : 'Phần Luyện Nghe'}</h3>
                  </div>
                  <span className="text-xs font-medium bg-indigo-50 text-indigo-900 px-2.5 py-1 rounded-full border border-indigo-200">
                    {listeningQuestionItems.filter(q => (q.type === 'listening_fill' || q.type === 'listening_fill_in_blank') ? !!fillAnswers[q.id]?.trim() : mcAnswers[q.id] !== undefined).length}/{listeningQuestionItems.length} đã làm
                  </span>
                </div>

                <div className="space-y-6">
                  {currentExam.listeningQuestions.map((q, idx) => {
                    const subQuestions = q.subQuestions?.length ? q.subQuestions : [q];
                    const isConversation = !!q.subQuestions?.length;
                    const isTfType = q.type === 'listening_tf' || q.type === 'listening_true_false';
                    const hasTtsPlayLimit = !q.audioUrl && !q.audioPromptUrl && q.maxAudioPlayCount === 2;
                    const ttsPlayKey = `${structuredAudioScope}::${q.id}`;
                    const ttsPlaysUsed = listeningPlayCounts[ttsPlayKey] || 0;

                    return (
                      <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-indigo-50/40 border border-indigo-100 space-y-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <span className="font-bold text-indigo-700 text-sm mt-0.5">{isConversation ? `Bài nghe ${idx + 1}:` : `Câu nghe ${idx + 1}:`}</span>
                            <div>
                              {!isStructuredHsk2Lesson && <p className="text-sm font-bold text-slate-900">{q.prompt}</p>}
                              {showStructuredPinyin && !isStructuredHsk2Lesson && q.pinyin && <p className="text-xs text-indigo-600 font-mono mt-0.5">Pinyin / Phiên âm: {q.pinyin}</p>}
                            </div>
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            isTfType
                              ? 'bg-amber-100 text-amber-900'
                              : q.type === 'listening_fill' || q.type === 'listening_fill_in_blank'
                              ? 'bg-purple-100 text-purple-900'
                              : 'bg-indigo-100 text-indigo-900'
                          }`}>
                            {isConversation
                              ? subQuestions.length > 1 ? 'Nghe hội thoại - trả lời nhiều câu' : 'Nghe hội thoại'
                              : isTfType
                              ? 'Nghe Phán Đoán Đúng / Sai'
                              : q.type === 'listening_fill' || q.type === 'listening_fill_in_blank'
                              ? 'Nghe Điền Tự Luận'
                              : 'Nghe Tích Trắc Nghiệm ABCD'}
                          </span>
                        </div>

                        {/* Audio Player Component */}
                        <div className="p-3 bg-white rounded-xl border border-indigo-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
                          <div className="flex items-center gap-2 text-indigo-950 font-semibold text-xs shrink-0">
                            <Volume2 className="w-4 h-4 text-indigo-600 animate-pulse" />
                            <span>File âm thanh bài nghe:</span>
                          </div>

                          {(q.audioUrl || q.audioPromptUrl) ? (
                            <audio
                              controls
                              src={getDriveAudioPlayerUrl(q.audioUrl || q.audioPromptUrl || '')}
                              className="w-full sm:max-w-md h-9 rounded-md"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (hasTtsPlayLimit && !handleStructuredAudioAttempt(ttsPlayKey).allowed) return;
                                speakText(q.audioText || q.pinyin || q.prompt);
                              }}
                              disabled={hasTtsPlayLimit && ttsPlaysUsed >= 2}
                              className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:cursor-not-allowed disabled:bg-slate-400 text-white font-bold text-xs px-3.5 py-2 rounded-lg transition cursor-pointer shadow-xs"
                            >
                              <Volume2 className="w-4 h-4" />
                              {hasTtsPlayLimit
                                ? ttsPlaysUsed >= 2 ? 'Đã nghe đủ 2 lần' : `Bấm để phát âm thanh (${ttsPlaysUsed}/2)`
                                : 'Bấm để phát âm thanh (Giọng đọc tự động TTS)'}
                            </button>
                          )}
                        </div>

                        <div className={isConversation ? 'space-y-3 pt-1' : ''}>
                          {subQuestions.map((subQuestion, subIdx) => (
                            <div
                              id={getQuestionAnchor(subQuestion.id)}
                              key={subQuestion.id}
                              className={`scroll-mt-32 ${isConversation ? 'p-3 bg-white/80 rounded-xl border border-indigo-100 space-y-2' : ''}`}
                            >
                              {isConversation && (
                                <div className="text-sm font-bold text-slate-900">
                                  Câu {subIdx + 1}: {subQuestion.prompt}
                                  {showStructuredPinyin && !isStructuredHsk2Lesson && subQuestion.pinyin && (
                                    <p className="text-xs text-indigo-600 font-mono mt-0.5">
                                      Pinyin / Phiên âm: {subQuestion.pinyin}
                                    </p>
                                  )}
                                </div>
                              )}
                              {renderListeningAnswer(subQuestion)}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SECTION 4: READING PASSAGES */}
            {currentExam.readingPassages && currentExam.readingPassages.length > 0 && (
              <div style={{ order: isHsk2Bai1 ? 30 : isHsk2Bai2To8 ? 20 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-sky-100 text-sky-800 font-bold flex items-center justify-center text-sm">
                      {isStructuredHsk2Lesson ? 'II' : '4'}
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">{isStructuredHsk2Lesson ? '阅读 · Đọc' : 'Phần Đọc Hiểu Đoạn Văn'}</h3>
                  </div>
                </div>

                <div className="space-y-6">
                  {currentExam.readingPassages.map((passage, pIdx) => (
                    <div key={passage.id} className="p-4 rounded-xl bg-sky-50/50 border border-sky-200 space-y-4">
                      <div className="flex items-center justify-between border-b border-sky-100 pb-2">
                        <h4 className="font-bold text-sky-900 text-sm flex items-center gap-2">
                          <FileText className="w-4 h-4 text-sky-700" /> {passage.title}
                        </h4>
                        {passage.content.trim() && (
                          <button
                            type="button"
                            onClick={() => speakText(passage.content)}
                            className="inline-flex items-center gap-1 text-xs text-sky-700 hover:text-sky-900 font-semibold cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" /> Nghe đọc đoạn văn
                          </button>
                        )}
                      </div>

                      {passage.content.trim() && (
                        <div className="p-3.5 bg-white border border-sky-100 rounded-lg text-sm text-slate-800 leading-relaxed font-sans">
                          {passage.content}
                        </div>
                      )}

                      <div className="space-y-4 pt-1">
                        {passage.questions.map((q, qIdx) => (
                          <React.Fragment key={q.id}>
                            {q.type === 'fill' && passage.questions[qIdx - 1]?.type !== 'fill' && passage.wordBank && passage.wordBank.length > 0 && (
                              <GivenWordBank words={passage.wordBank} label="Bài 3 · Điền từ cho sẵn vào chỗ trống (Chọn từ thích hợp để điền vào câu):" />
                            )}
                            <div id={getQuestionAnchor(q.id)} className="scroll-mt-32 p-3.5 rounded-lg bg-white border border-slate-200 space-y-2">
                            <p className="text-xs font-bold text-slate-700">
                              Câu {qIdx + 1}: {q.prompt}
                            </p>
                            {q.options && q.options.length > 0 ? (
                              <div className={getOptionGridClass(q.options)}>
                                {(shuffledChoiceOptions.get(q.id) || q.options.map((text, originalIndex) => ({ text, originalIndex }))).map(({ text: opt, originalIndex }) => {
                                  const isSelected = mcAnswers[q.id] === originalIndex;
                                  return (
                                    <button
                                      type="button"
                                      key={originalIndex}
                                      onClick={() => handleMcSelect(q.id, originalIndex)}
                                      className={`text-left text-xs p-2.5 rounded-lg border transition cursor-pointer flex items-center gap-2 ${
                                        isSelected
                                          ? 'bg-sky-50 border-sky-500 text-sky-900 font-medium ring-1 ring-sky-500'
                                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      <span
                                        className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 text-[9px] font-bold ${
                                          isSelected ? 'border-sky-600 bg-sky-600 text-white' : 'border-slate-300'
                                        }`}
                                      >
                                        {isSelected ? '✓' : ''}
                                      </span>
                                      <span>{opt}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : q.type === 'fill' ? (
                              <input
                                type="text"
                                value={fillAnswers[q.id] || ''}
                                onChange={(e) => handleFillChange(q.id, e.target.value)}
                                placeholder="Nhập từ thích hợp bằng chữ Hán..."
                                className="w-full p-3 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                              />
                            ) : (
                              <textarea
                                rows={2}
                                value={essayAnswers[q.id] || ''}
                                onChange={(e) => handleEssayChange(q.id, e.target.value)}
                                placeholder="Nhập câu trả lời bằng chữ Hán..."
                                className="w-full p-3 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                              />
                            )}
                            </div>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SECTION 5: ESSAY QUESTIONS */}
            {currentExam.essayQuestions.length > 0 && (
              <div style={{ order: isHsk2Bai1 ? 22 : isHsk2Bai2To8 ? 31 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 font-bold flex items-center justify-center text-sm">
                      {isHsk2Bai1 ? 'IV' : isHsk2Bai2To8 ? 'III' : '5'}
                    </span>
                    <h3 className="font-bold text-slate-800 text-lg">{isHsk2Bai1 ? '写作 · Bài 3–5 (Viết)' : isHsk2Bai2To8 ? '写作 · Bài 2–4 (Viết)' : 'Phần Viết & Tự Luận'}</h3>
                  </div>
                </div>

                <div className="space-y-6">
                  {essayQuestionGroups.map((group) => (
                    <section key={group.key} className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/20 p-4">
                      <div className="flex items-start justify-between gap-3 border-b border-amber-100 pb-3">
                        <h4 className="text-sm font-extrabold leading-relaxed text-amber-950">{group.title}</h4>
                        <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                          {group.questions.length} câu
                        </span>
                      </div>

                      <div className="space-y-4">
                        {group.questions.map((q, idx) => {
                    if (q.type === 'error_correction') {
                      const answer = parseErrorCorrectionAnswer(essayAnswers[q.id]);
                      const updateAnswer = (patch: Partial<ErrorCorrectionAnswer>) => {
                        const next: ErrorCorrectionAnswer = {
                          judgement: patch.judgement || answer.judgement || 'correct',
                          correction: patch.correction ?? (answer.correction || '')
                        };
                        handleEssayChange(q.id, serializeErrorCorrectionAnswer(next));
                      };

                      return (
                        <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-amber-200 space-y-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-slate-800">Câu {idx + 1}: {q.prompt}</p>
                              <p className="mt-1 text-xs text-slate-500">Phán đoán trước. Nếu chọn Sai, hãy nhập câu đã sửa.</p>
                            </div>
                            <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">Tự luận</span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={`Phán đoán câu ${idx + 1}`}>
                            {([
                              ['correct', 'Đúng', 'border-emerald-200 bg-emerald-50 text-emerald-900'],
                              ['incorrect', 'Sai', 'border-rose-200 bg-rose-50 text-rose-900']
                            ] as const).map(([value, label, classes]) => (
                              <label key={value} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-bold ${classes}`}>
                                <input
                                  type="radio"
                                  name={`error-correction-${q.id}`}
                                  checked={answer.judgement === value}
                                  onChange={() => updateAnswer({ judgement: value })}
                                  className="h-4 w-4"
                                />
                                {label}
                              </label>
                            ))}
                          </div>

                          {answer.judgement === 'incorrect' && (
                            <textarea
                              rows={2}
                              value={answer.correction || ''}
                              onChange={(event) => updateAnswer({ judgement: 'incorrect', correction: event.target.value })}
                              placeholder="Nhập câu đúng đã sửa..."
                              className="w-full rounded-lg border border-rose-200 bg-white p-3 text-sm outline-none transition focus:border-rose-500 focus:ring-2 focus:ring-rose-500"
                            />
                          )}
                        </div>
                      );
                    }

                          return (
                      <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            {(() => {
                              const label = group.questions.length === 1 ? 'Đề bài: ' : `Câu ${idx + 1}: `;
                              const prompt = q.prompt || '';
                              const match = prompt.match(/^(.*?Dùng ít nhất \d+ (?:trong )?(?:các )?từ\/cấu trúc(?: sau)?:)\s*(.+?)[。.]?\s*$/su);
                              const words = match ? match[2].split('、').map((word) => word.trim()).filter(Boolean) : [];
                              if (!match || words.length < 2) {
                                return <p className="text-sm font-semibold text-slate-800">{label}{prompt}</p>;
                              }
                              return (
                                <>
                                  <p className="text-sm font-semibold text-slate-800">{label}{match[1]}</p>
                                  <GivenWordBank words={words} label="Từ / cấu trúc cho sẵn:" className="mt-2" />
                                </>
                              );
                            })()}
                            {group.questions.length === 1 && (
                              <p className="mt-2 text-xs font-semibold text-slate-500">Bài làm:</p>
                            )}
                          </div>
                        </div>

                        {q.imageUrl && (
                          <div className="my-2">
                            <img
                              src={getDriveMediaPlayerUrl(q.imageUrl)}
                              alt={q.imageAlt || `Hình ảnh đề bài câu ${idx + 1}`}
                              className="max-h-72 max-w-full rounded-xl border border-slate-200 object-contain bg-white shadow-2xs"
                            />
                            {q.imageHint && <p className="mt-1 text-sm font-semibold text-slate-700">{q.imageHint}</p>}
                          </div>
                        )}

                        <textarea
                          rows={3}
                          value={essayAnswers[q.id] || ''}
                          onChange={(e) => handleEssayChange(q.id, e.target.value)}
                          placeholder="Nhập bài viết hoặc câu tự luận tại đây..."
                          className="w-full p-3 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition"
                        />
                      </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            )}

            {/* SECTION 6: PRODUCTION SKILLS */}
            {speakingTaskGroups.length > 0 && (
              <div style={{ order: isStructuredHsk2Lesson ? 40 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center text-sm">
                      {isHsk2Bai1 ? 'II' : isHsk2Bai2To8 ? 'IV' : '6'}
                    </span>
                    <div>
                      <h3 className="font-bold text-slate-800 text-lg">{isHsk2Bai1 || isHsk2Bai2To8 ? '口语 · Nói' : 'Kỹ năng nói'}</h3>
                      <p className="text-xs text-slate-500">Mỗi bài có ghi âm, dừng, nghe lại, ghi âm lại và tải file lên.</p>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
                    {Object.keys(audioRecords).length}/{currentExam.speakingQuestions.length} bài nói đã ghi âm
                  </span>
                </div>

                {!isStructuredHsk2Lesson && speakingTaskGroups.some((group) => group.key === 'reading_aloud') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2">
                    <span className="text-xs text-indigo-900">Pinyin phần 朗读 đang ẩn mặc định.</span>
                    <button
                      type="button"
                      onClick={() => setShowSpeakingPinyin((value) => !value)}
                      className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                    >
                      {showSpeakingPinyin ? 'Ẩn pinyin' : 'Hiện pinyin'}
                    </button>
                  </div>
                )}

                <div className="space-y-6">
                  {speakingTaskGroups.map((group, groupIndex) => {
                    const questionOffset = speakingTaskGroups
                      .slice(0, groupIndex)
                      .reduce((total, previousGroup) => total + previousGroup.questions.length, 0);

                    return (
                    <section key={group.key} className="space-y-3" aria-label={group.title}>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <h4 className="font-bold text-slate-800">{group.title}</h4>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {group.questions.length} bài · giáo viên chấm
                        </span>
                      </div>
                      {group.questions.map((q, idx) => {
                        const questionNumber = questionOffset + idx + 1;

                        return (
                        <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-500">Câu {questionNumber}</span>
                            {q.preparationSeconds && (
                              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                Chuẩn bị {q.preparationSeconds} giây
                              </span>
                            )}
                          </div>
                          {q.explanation && group.key === 'self_introduction' && (
                            <p className="text-sm text-slate-700 leading-relaxed">{q.explanation}</p>
                          )}
                          {q.imageUrl && (
                            <img
                              src={getDriveMediaPlayerUrl(q.imageUrl)}
                              alt={q.imageAlt || `Hình ảnh luyện nói câu ${questionNumber}`}
                              className="max-h-72 max-w-full rounded-xl border border-slate-200 object-contain bg-white shadow-2xs"
                            />
                          )}
                          <AudioRecorder
                            label={q.prompt}
                            questionId={q.id}
                            taskGroup={q.taskGroup}
                            pinyin={!isStructuredHsk2Lesson && group.key === 'reading_aloud' && showSpeakingPinyin ? q.pinyin : undefined}
                            onAudioRecorded={(rec) => handleAudioRecorded(q.id, rec)}
                          />
                        </div>
                        );
                      })}
                    </section>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SECTION 7: TRANSLATION PRACTICE (3 TYPES, NO EMOJIS, NO PINYIN, NO HINTS) */}
            {currentExam.translationQuestions && currentExam.translationQuestions.length > 0 && (
              <div style={{ order: isStructuredHsk2Lesson ? 50 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-800 font-bold flex items-center justify-center text-sm">
                      {isStructuredHsk2Lesson ? 'V' : '7'}
                    </span>
                    <div>
                      <h3 className="font-bold text-slate-800 text-lg">{isStructuredHsk2Lesson ? '翻译 · Dịch' : 'Kỹ năng dịch'}</h3>
                      <p className="text-xs text-slate-500">
                        Bao gồm dịch ghi âm phát âm, dịch câu viết Hán tự và dịch Trung - Việt
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200">
                    {currentExam.translationQuestions.length} câu dịch
                  </span>
                </div>

                {currentExam.translationQuestions.some((question) => question.translationType === 'vi_to_zh_audio') && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3">
                    <p className="text-sm font-bold text-sky-900">
                        Dịch nói Việt → Trung
                    </p>
                    <p className="mt-1 text-xs text-slate-700">
                      <span className="font-semibold text-sky-900">Dịch câu tiếng Việt sang tiếng Trung</span>, sau đó{' '}
                      <span className="font-semibold text-rose-700">ghi âm câu tiếng Trung</span> bạn vừa dịch.
                    </p>
                    <p className="mt-2 text-[11px] font-medium text-slate-600">
                      ① Đọc câu tiếng Việt → ② Dịch sang tiếng Trung → ③ Ghi âm câu dịch
                    </p>
                  </div>
                )}
                {currentExam.translationQuestions.some((question) => question.translationType === 'zh_to_vi_audio') && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <p className="text-sm font-bold text-emerald-900">Dịch ghi âm Trung → Việt</p>
                    <p className="mt-1 text-xs text-slate-700">
                      <span className="font-semibold text-emerald-900">Nghe câu tiếng Trung</span>, sau đó{' '}
                      <span className="font-semibold text-rose-700">ghi âm bản dịch tiếng Việt</span>.
                    </p>
                  </div>
                )}

                <div className="space-y-3">
                  {currentExam.translationQuestions.map((q, idx) => {
                    // Dạng ghi âm: Việt → Trung hoặc Trung → Việt
                    if (q.translationType === 'vi_to_zh_audio' || q.translationType === 'zh_to_vi_audio') {
                      const isZhToViAudio = q.translationType === 'zh_to_vi_audio';
                      return (
                        <div
                          id={getQuestionAnchor(q.id)}
                          key={q.id}
                          className="scroll-mt-32 grid gap-4 rounded-xl border border-slate-200 bg-white px-4 py-4 md:grid-cols-[minmax(0,1fr)_260px] md:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg bg-sky-100 px-2 text-sm font-bold text-sky-800">
                                {idx + 1}
                              </span>
                              <span className="text-sm font-bold text-slate-700">Câu {idx + 1}</span>
                            </div>
                            <p className="mt-3 text-lg font-bold leading-snug text-slate-900">
                              {getTranslationPromptText(q.prompt)}
                            </p>
                            <span className="mt-2 inline-flex rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800">
                              {isZhToViAudio ? 'Dịch sang tiếng Việt' : 'Dịch sang tiếng Trung'}
                            </span>
                            {q.preparationSeconds && (
                              <span className="ml-2 mt-2 inline-flex rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
                                Chuẩn bị {q.preparationSeconds} giây
                              </span>
                            )}
                          </div>

                          <div className="md:border-l md:border-slate-200 md:pl-4">
                            <AudioRecorder
                              compact
                              label={`Câu ${idx + 1}: ${getTranslationPromptText(q.prompt)}`}
                              questionId={q.id}
                              taskGroup={q.taskGroup}
                              onAudioRecorded={(rec) => handleAudioRecorded(q.id, rec)}
                            />
                            {!audioRecords[q.id] && (
                              <p className="mt-2 text-xs font-medium text-slate-500">Chưa có bản ghi âm</p>
                            )}
                          </div>
                        </div>
                      );
                    }

                    // Dạng 2: Cho câu tiếng Việt -> Viết câu tiếng Trung
                    if (q.translationType === 'vi_to_zh_text') {
                      return (
                      <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-5 rounded-xl bg-white border-2 border-sky-200 shadow-sm space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-bold bg-sky-100 border border-sky-200 text-sky-900">
                              Dịch viết Việt → Trung
                            </span>
                          </div>

                          <div>
                            <p className="text-lg font-bold leading-snug text-slate-900">
                              Câu {idx + 1}: <span className="text-slate-900">{q.prompt}</span>
                            </p>
                            <p className="text-sm text-slate-600 mt-2">
                              Hãy gõ câu dịch bằng chữ Hán:
                            </p>
                          </div>

                          <textarea
                            rows={3}
                            value={essayAnswers[q.id] || ''}
                            onChange={(e) => handleEssayChange(q.id, e.target.value)}
                            placeholder="Nhập câu dịch bằng chữ Hán..."
                            className="w-full p-3 border border-sky-200 rounded-lg text-base bg-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                          />
                        </div>
                      );
                    }

                    // Dạng 3: Cho câu tiếng Trung -> Dịch thành tiếng Việt
                    if (q.translationType === 'zh_to_vi_text') {
                      return (
                      <div id={getQuestionAnchor(q.id)} key={q.id} className="scroll-mt-32 p-5 rounded-xl bg-white border-2 border-sky-200 shadow-sm space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-bold bg-sky-100 border border-sky-200 text-sky-900">
                              Dịch viết Trung → Việt
                            </span>
                          </div>

                          <div>
                            <p className="text-lg font-bold leading-snug text-slate-900">
                              Câu {idx + 1}: {q.prompt}
                            </p>
                            <p className="text-sm text-slate-600 mt-2">
                              Hãy dịch câu Tiếng Trung trên sang Tiếng Việt chuẩn:
                            </p>
                          </div>

                          <textarea
                            rows={3}
                            value={essayAnswers[q.id] || ''}
                            onChange={(e) => handleEssayChange(q.id, e.target.value)}
                            placeholder="Nhập bản dịch Tiếng Việt của bạn..."
                            className="w-full p-3 border border-sky-200 rounded-lg text-base bg-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                          />
                        </div>
                      );
                    }

                    return null;
                  })}
                </div>
              </div>
            )}

            {/* ADDITIONAL AUDIO FILES */}
            <div style={{ order: isStructuredHsk2Lesson ? 60 : undefined }} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-slate-800 text-lg">File ghi âm bổ sung</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Có thể thêm nhiều file ngoài các câu hỏi có sẵn. Mỗi file đều có nút nghe lại và xóa.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full w-fit">
                  {additionalAudioSlots.filter((slot) => Boolean(slot.record)).length} file bổ sung
                </span>
              </div>

              {additionalAudioSlots.length > 0 && (
                <div className="space-y-3">
                  {additionalAudioSlots.map((slot, index) => (
                    <AudioRecorder
                      key={slot.id}
                      label={`File ghi âm bổ sung ${index + 1}`}
                      onAudioRecorded={(record) => handleAdditionalAudioRecorded(slot.id, record)}
                    />
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={addAdditionalAudioSlot}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Plus className="w-4 h-4" />
                Thêm file ghi âm
              </button>
            </div>
          </div>
        )}

        {/* Error message */}
        {subError && (
          <div className="flex items-center gap-2 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
            <AlertCircle className="w-5 h-5 shrink-0 text-red-600" />
            <span>{subError}</span>
          </div>
        )}

        {/* Submit Button */}
        {isVocabDone && (
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 disabled:opacity-60 text-white font-bold text-base px-8 py-3.5 rounded-xl shadow-md transition cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Đang nộp bài & lưu ghi âm...
                </>
              ) : (
                <>
                  <Send className="w-5 h-5" /> Nộp bài tập
                </>
              )}
            </button>
          </div>
        )}
          </div>

          {isExamLayoutVisible && (
            <ExamQuestionNavigator
              groups={navigationGroups}
              answered={navigationAnswered}
              total={navigationTotal}
            />
          )}
        </div>
          </>
        ) : (
          <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl text-slate-500 space-y-2">
            <BookOpen className="w-8 h-8 text-teal-500 mx-auto" />
            <p className="font-bold text-slate-700 text-base">
              Vui lòng điền họ tên, lớp học và chọn cấp bậc / bài học / đề thi để bắt đầu.
            </p>
            <p className="text-xs text-slate-500">
              Điền thông tin học sinh trước, sau đó chọn bước 1 và chọn bài cụ thể ở bước 2.
            </p>
          </div>
        )}
      </form>

      {/* SUCCESS MODAL AFTER SUBMISSION */}
      {submittedId && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
            <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto text-emerald-600">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div>
              <h3 className="text-xl font-bold text-slate-800">Nộp Bài Thành Công!</h3>
              <p className="text-sm text-slate-600 mt-1">
                Bài tập và file ghi âm đã được gửi tới hệ thống. Vui lòng lưu lại mã bên dưới để xem điểm:
              </p>
            </div>

            {/* ID Display Box */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="text-left">
                <span className="text-xs text-slate-500 font-medium uppercase block">Mã bài nộp của bạn</span>
                <span className="text-2xl font-mono font-bold text-teal-700 tracking-wider">{submittedId}</span>
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(submittedId)}
                className="inline-flex items-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold text-xs px-3 py-2 rounded-lg transition cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                {copiedId ? 'Đã chép!' : 'Sao chép mã'}
              </button>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onSuccessNavigateToResult(submittedId)}
                className="w-full inline-flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 text-white font-bold py-3 rounded-xl transition cursor-pointer text-sm"
              >
                Xem Kết Quả & Nhận Xét GV <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubmittedId(null);
                  setMcAnswers({});
                  setFillAnswers({});
                  setArrangeAnswers({});
                  setEssayAnswers({});
                  setUnlockedReference({});
                  setAudioRecords({});
                  setAdditionalAudioSlots([]);
                  setStructuredAnswers({});
                  listeningPlayCountsRef.current = {};
                  setListeningPlayCounts({});
                  setSubmissionId(createSubmissionId());
                  clearDraft();
                }}
                className="w-full text-xs text-slate-500 hover:text-slate-800 py-2 transition"
              >
                Đóng thông báo & Làm bài khác
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
