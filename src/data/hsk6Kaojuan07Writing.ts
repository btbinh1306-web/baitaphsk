import { ExamLesson } from '../types';

// HSK 3.0 六级 写作 (第81—82题), sent by the teacher in chat. The model answers are
// only stored as the reference for grading; students do not see them while writing.

const ID = 'hsk6-kaojuan-07-writing';

export const HSK6_KAOJUAN_07_WRITING_EXAM: ExamLesson = {
  id: ID,
  title: 'HSK 6 (3.0) - 考卷（七）写作',
  level: 'HSK 6',
  description: 'HSK 3.0 六级 写作：2 câu viết (第81—82题) — một thông báo ≥150 chữ và một bài nghị luận ≥300 chữ. Thời gian làm bài 45 phút.',
  instruction: '写作部分共2题。第81题不少于150字，第82题不少于300字。',
  timeLimitEnabled: true,
  timeLimitMinutes: 45,
  mcQuestions: [],
  fillQuestions: [],
  arrangeQuestions: [],
  readingPassages: [],
  listeningQuestions: [],
  essayQuestions: [
    {
      id: `${ID}-w81`,
      type: 'essay',
      tier: 'tier3',
      prompt: '第81题：学校图书馆因系统升级和设备检修，将于下周一至周三暂停开放。请代表图书馆办公室写一则通知，不少于150字。',
      suggestedAnswer: '通知\n\n各位老师、同学：\n\n为进一步提升图书馆的服务质量，图书馆将对借还书系统进行升级，并对馆内电脑、空调等设备进行检修。因此，图书馆将于下周一至周三暂停开放，下周四起恢复正常开放。\n\n暂停开放期间，借还书、阅览室和电子阅览室服务均暂停办理。已借图书的到期时间将统一顺延至下周五，逾期不收取任何费用。如需查阅电子资源，可登录学校图书馆网站在线使用。\n\n因此给大家带来的不便，敬请谅解。如有疑问，请拨打图书馆办公室电话咨询。\n\n特此通知。\n\n图书馆办公室\n××年×月×日',
      maxScore: 10
    },
    {
      id: `${ID}-w82`,
      type: 'essay',
      tier: 'tier3',
      prompt: '第82题：近年来，远程办公和灵活办公越来越普遍。有人认为，在家或在任何地方工作可以节省通勤时间，让工作与生活更平衡；也有人认为，长期远程办公会降低团队沟通的效率，让工作和生活的界限变得模糊。请写一篇不少于300字的文章，说明你对这个问题的看法。',
      suggestedAnswer: '近年来，随着网络技术的发展，远程办公和灵活办公越来越普遍。对此，人们看法不一。我认为，远程办公有明显的优点，但只有合理安排，才能真正发挥它的价值。\n\n首先，远程办公可以节省大量通勤时间。在大城市，很多人每天要在路上花一两个小时。如果在家工作，这些时间就可以用来休息、锻炼或陪伴家人，工作与生活也能更加平衡。其次，灵活的工作方式让员工可以根据自己的状态安排任务，有助于提高效率。\n\n然而，远程办公的问题也不容忽视。团队成员不在同一个地方，很多问题无法当面及时沟通，容易产生误会，影响合作效率。同时，在家工作时，工作和生活的界限容易变得模糊，有的人下班后还在回复消息，反而更加疲惫。\n\n因此，我认为比较理想的方式是“混合办公”。公司可以规定每周固定几天到办公室开会、讨论，其余时间允许员工远程工作；还应该利用在线工具建立清楚的沟通规则。员工自己也要合理安排时间，给工作和生活划出明确的界限。\n\n总之，远程办公不是万能的，也不应被完全否定。只要扬长避短，它就能成为一种更加高效、更加人性化的工作方式。',
      maxScore: 10
    }
  ],
  speakingQuestions: [],
  translationQuestions: [],
  handwritingQuestions: []
};
