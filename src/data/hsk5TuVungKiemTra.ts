import { ExamLesson, Question } from '../types';
import { emptyLesson } from './hsk6De1Matching';

// HSK 5 · Bài kiểm tra từ vựng, from the teacher's "Bài kiểm tra từ vựng tiếng Trung.docx".
// Parts I–IV are graded automatically; Part VI (dịch câu) is graded by the teacher.

const ID = 'hsk5-kiem-tra-tu-vung-1';
const pad = (value: number) => String(value).padStart(2, '0');

// Part I: Vietnamese meaning → Chinese word. Extra spellings only where the
// meaning is a phrase that is commonly written another way.
const PART1: Array<[string, string]> = [
  ['chính sách', '政策'], ['biện pháp', '措施'], ['nhằm vào', '针对'], ['có hiệu quả', '有效'],
  ['nhiệm vụ', '任务'], ['thỏa mãn, đáp ứng', '满足'], ['thực hiện, đạt được', '实现'], ['hiện thực', '现实'],
  ['xác nhận', '确认'], ['thu thập', '收集'], ['thách thức', '挑战'], ['rủi ro', '风险'],
  ['bối cảnh', '背景'], ['giải thích', '解释'], ['quan sát', '观察'], ['có hạn', '有限'],
  ['tín hiệu', '信号'], ['nhận diện', '识别'], ['truyền đạt', '传递'], ['quản lý', '管理'],
  ['đặt nền móng', '打下基础|打基础|奠定基础'], ['tiến thêm một bước', '进一步'], ['cải thiện', '改善'], ['rõ rệt', '明显'],
  ['chất lượng', '质量'], ['vật liệu', '材料'], ['tài liệu', '资料'], ['liệu có hay không', '是否'],
  ['cân nhắc', '考虑'], ['suy nghĩ', '思考'], ['gu thẩm mỹ', '品味'], ['thời thượng', '时尚'],
  ['biểu tượng, dấu hiệu', '标志'], ['liên quan, liên hệ', '关联'], ['quyền thế', '权势'], ['nằm ở', '位于'],
  ['để ý, bận tâm', '在乎'], ['đạt được, giành được', '获得'], ['đảm bảo', '确保'], ['theo đuổi', '追求']
];

const PART2: Array<[string, [string, string], 'A' | 'B', string]> = [
  ['这个消息来得很______，我们一点准备都没有。', ['突然', '忽然'], 'A', '“来得很突然”dùng như tính từ, 忽然 chỉ làm phó từ.'],
  ['这家公司正______资金不足的问题。', ['面临', '对面'], 'A', '面临: đối mặt với khó khăn.'],
  ['超市就在医院的______。', ['面临', '对面'], 'B', '对面: phía đối diện.'],
  ['这组数据______了人们消费习惯的变化。', ['反应', '反映'], 'B', '反映: phản ánh tình hình.'],
  ['老师一提问，学生们的______都很快。', ['反应', '反映'], 'A', '反应: phản ứng.'],
  ['这篇作文写得太乱了，你______写一遍吧。', ['重复', '重新'], 'B', '重新: làm lại từ đầu.'],
  ['请不要______别人说过的话。', ['重复', '重新'], 'A', '重复: lặp lại điều đã có.'],
  ['数学是我最______的科目。', ['擅长', '善于'], 'A', '擅长 đi với danh từ, còn 善于 phải đi với động từ.'],
  ['请告诉我你的微信______。', ['账号', '账户'], 'A', '账号: tên đăng nhập.'],
  ['我想在这家银行开一个______。', ['账号', '账户'], 'B', '账户: tài khoản ngân hàng.'],
  ['学生应该______基本的汉字和词汇。', ['掌握', '把握'], 'A', '掌握: nắm vững kiến thức, kỹ năng.'],
  ['这次比赛我有十分的______。', ['掌握', '把握'], 'B', '把握: sự chắc chắn (danh từ).'],
  ['天气______越来越冷了。', ['变得', '变成'], 'A', '变得: sau đó là tính từ.'],
  ['水在零度以下会______冰。', ['变得', '变成'], 'B', '变成: sau đó là danh từ.'],
  ['屏幕上______的时间是八点。', ['显示', '现实'], 'A', '显示: hiển thị.']
];

const PART3 = {
  bank: ['根据', '统计', '数据', '同比', '环比', '高于', '增长速度', '季度', '预期', '放缓', '刺激', '政策'],
  rows: [
    ['______国家统计局的报告，今年经济保持稳定增长。', '根据'],
    ['这份______表很详细，一眼就能看清各地的人口变化。', '统计'],
    ['我们需要更多可靠的______来支持这个结论。', '数据'],
    ['今年第三季度的销售额比去年同期增长了8%，这是______增长。', '同比'],
    ['第三季度的销售额比第二季度增长了3%，这是______增长。', '环比'],
    ['本月的平均气温______去年同期。', '高于'],
    ['这个国家的经济______很快，十年里翻了一番。', '增长速度'],
    ['公司每个______都要开一次总结会。', '季度'],
    ['这次的销售结果比我们的______好得多。', '预期'],
    ['受天气影响，工程的进度明显______了。', '放缓']
  ] as Array<[string, string]>
};

const PART4 = {
  bank: ['焦虑', '情绪', '撒谎', '奖励', '惩罚', '宠物', '互动', '艰苦', '无奈', '仪式', '款式', '服用'],
  rows: [
    ['考试前她总是很______，晚上睡不着觉。', '焦虑'],
    ['孩子要诚实，不能______。', '撒谎'],
    ['他的______不太稳定，一点小事就会生气。', '情绪'],
    ['这种药每天要______两次，饭后吃。', '服用'],
    ['老师在课堂上多和学生______，课堂气氛会更好。', '互动'],
    ['因为多次迟到，他受到了老板的______。', '惩罚'],
    ['她养了一只小狗做______，每天都带它散步。', '宠物'],
    ['公司发了奖金，作为对优秀员工的______。', '奖励'],
    ['山区的生活条件非常______。', '艰苦'],
    ['毕业典礼是一个重要的______。', '仪式']
  ] as Array<[string, string]>
};

const PART6: Array<[string, string, string]> = [
  ['Cô ấy đột nhiên cảm thấy rất bất lực trước những lời công kích của mọi người.', '忽然、无奈、攻击', '她忽然对大家的攻击感到很无奈。'],
  ['Anh ấy vừa chịu một chấn thương lớn, đừng kích thích anh ấy nữa, cũng đừng làm mọi chuyện rối thêm.', '刺激、创伤、搞', '他刚受了很大的创伤，你别再刺激他了，也别把事情搞得更乱。'],
  ['Chiếc túi này kiểu dáng đẹp, lại bền, tổng cộng chỉ có hai trăm tệ.', '款式、耐用、总共', '这个包款式很好看，也很耐用，总共才两百块。'],
  ['Anh ấy giỏi thao tác máy tính, nhưng vẫn phải luyện tập lặp đi lặp lại.', '操作、善于、反复', '他善于操作电脑，但还是要反复练习。'],
  ['Hai công ty trao đổi ý kiến, chuyển đổi chiến lược, kéo dài thời gian hợp tác và mở rộng quy mô.', '交换、转变、延长、扩大', '两家公司交换了意见，转变了策略，延长了合作时间，还扩大了规模。']
];

const part1Questions: Question[] = PART1.map(([meaning, answers], index) => {
  const main = answers.split('|')[0];
  return {
    id: `${ID}-p1-${pad(index + 1)}`,
    type: 'fill',
    tier: 'tier1',
    prompt: meaning,
    answer: main,
    acceptableAnswers: answers,
    fillGroup: `${ID}-p1`,
    fillGroupTitle: 'Phần I · Dịch từ tiếng Việt sang tiếng Trung (viết chữ Hán)',
    explanation: `Đáp án: ${main}`
  };
});

const bankQuestions = (part: 'p3' | 'p4', title: string, set: { bank: string[]; rows: Array<[string, string]> }): Question[] => (
  set.rows.map(([prompt, answer], index) => ({
    id: `${ID}-${part}-${pad(index + 1)}`,
    type: 'fill',
    tier: 'tier2',
    prompt,
    answer,
    acceptableAnswers: answer,
    wordBank: set.bank,
    fillGroup: `${ID}-${part}`,
    fillGroupTitle: title,
    explanation: `Đáp án: ${answer}`
  }))
);

const part2Questions: Question[] = PART2.map(([prompt, options, answer, explanation], index) => ({
  id: `${ID}-p2-${pad(index + 1)}`,
  type: 'mc',
  tier: 'tier2',
  prompt,
  options: [`A. ${options[0]}`, `B. ${options[1]}`],
  keepOptionOrder: true,
  answer: answer === 'A' ? 0 : 1,
  explanation: `Đáp án: ${answer} ${options[answer === 'A' ? 0 : 1]}. ${explanation}`,
  taskGroup: `${ID}-p2`,
  taskGroupTitle: 'Phần II · Chọn từ đúng',
  instruction: 'Chọn từ thích hợp nhất điền vào chỗ trống.'
}));

const translationQuestions: Question[] = PART6.map(([prompt, words, answer], index) => ({
  id: `${ID}-p6-${index + 1}`,
  type: 'translation',
  translationType: 'vi_to_zh_text',
  tier: 'tier3',
  prompt: `${prompt} （${words}）`,
  suggestedAnswer: answer,
  referenceAnswers: [answer],
  requiredElements: [`Dùng đủ các từ: ${words}`, 'Đúng ngữ pháp'],
  teacherReviewRequired: true,
  explanation: 'Mỗi câu 2 điểm: đúng ngữ pháp 1 điểm, dùng đủ và đúng các từ gợi ý 1 điểm. Chấp nhận cách dịch khác nếu đúng ngữ pháp và dùng đủ từ gợi ý.',
  maxScore: 2
}));

export const HSK5_KIEM_TRA_TU_VUNG_EXAM: ExamLesson = {
  id: ID,
  title: 'HSK 5 · Bài kiểm tra từ vựng tiếng Trung',
  level: 'HSK 5',
  description: 'Bài kiểm tra từ vựng 45 phút: dịch từ Việt → Trung (40 từ), chọn từ đúng (15 câu), điền từ chủ đề kinh tế – thống kê (10 câu), điền từ chủ đề xã hội – tâm lý – đời sống (10 câu) và dịch câu (5 câu, giáo viên chấm).',
  instruction: 'Phần III và IV: mỗi từ chỉ dùng một lần, có 2 từ thừa. Phần dịch câu phải dùng đủ các từ gợi ý trong ngoặc.',
  timeLimitEnabled: true,
  timeLimitMinutes: 45,
  ...emptyLesson,
  mcQuestions: part2Questions,
  fillQuestions: [
    ...part1Questions,
    ...bankQuestions('p3', 'Phần III · Điền từ vào chỗ trống: kinh tế và thống kê (mỗi từ dùng một lần, có 2 từ thừa)', PART3),
    ...bankQuestions('p4', 'Phần IV · Điền từ vào chỗ trống: xã hội, tâm lý và đời sống (mỗi từ dùng một lần, có 2 từ thừa)', PART4)
  ],
  translationQuestions
};
