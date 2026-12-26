import { ExamLesson } from '../types';
import { buildQuanzhenExams } from './hsk6QuanzhenMoniBuilder';
import { QUANZHEN_01 } from './hsk6QuanzhenMoni01';
import { QUANZHEN_02 } from './hsk6QuanzhenMoni02';
import { QUANZHEN_03 } from './hsk6QuanzhenMoni03';
import { QUANZHEN_04 } from './hsk6QuanzhenMoni04';
import { QUANZHEN_05 } from './hsk6QuanzhenMoni05';

export const HSK6_QUANZHEN_MONI_EXAMS: ExamLesson[] = [
  QUANZHEN_01,
  QUANZHEN_02,
  QUANZHEN_03,
  QUANZHEN_04,
  QUANZHEN_05
].flatMap(buildQuanzhenExams);
