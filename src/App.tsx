import React, { useState, useEffect } from 'react';
import { Header, TabType } from './components/Header';
import { StudentExamForm } from './components/StudentExamForm';
import { TeacherPortal } from './components/TeacherPortal';
import { ResultLookup } from './components/ResultLookup';
import { GasSetupModal } from './components/GasSetupModal';
import { ExamLesson } from './types';
import { sanitizeExamSections } from './utils/lessonParser';
import {
  fetchServerCustomExams,
  fetchServerDeletedExamIds,
  saveServerCustomExam,
  deleteServerCustomExam
} from './services/apiService';

const CUSTOM_EXAMS_STORAGE_KEY = 'hsk_custom_exams_v2';

function loadCachedExams(): ExamLesson[] {
  try {
    const saved = localStorage.getItem(CUSTOM_EXAMS_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : null;
    return Array.isArray(parsed) ? parsed.map((exam) => sanitizeExamSections(exam)) : [];
  } catch (error) {
    console.warn('Failed to load cached exams:', error);
    return [];
  }
}

function loadCachedDeletedExamIds(): string[] {
  try {
    const saved = localStorage.getItem('hsk_deleted_exam_ids');
    const parsed = saved ? JSON.parse(saved) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('Failed to load cached deleted exam IDs:', error);
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabType>('STUDENT');
  const [lookupSubmissionId, setLookupSubmissionId] = useState<string>('');
  const [customExams, setCustomExams] = useState<ExamLesson[]>(loadCachedExams);
  const [deletedExamIds, setDeletedExamIds] = useState<string[]>(loadCachedDeletedExamIds);

  // Load custom exams and deleted exam IDs from server API & localStorage on mount
  useEffect(() => {
    async function initData() {
      let localExams: ExamLesson[] = loadCachedExams();
      let localDeleted: string[] = loadCachedDeletedExamIds();

      // Push previous local delete intents once so an old local-only deletion
      // is also applied to the shared backend after an app update.
      if (localDeleted.length) {
        await Promise.all(localDeleted.map((id) => deleteServerCustomExam(id)));
      }

      // Try server first for sync across devices.
      const serverExams = await fetchServerCustomExams();
      const serverDeleted = await fetchServerDeletedExamIds();
      const mergedDeleted = Array.from(new Set([...serverDeleted, ...localDeleted]));
      const deletedSet = new Set(mergedDeleted);
      const remoteExams = serverExams || [];

      // The lazy sync below can take several seconds on a cold Apps Script request.
      // Cached lessons keep the last known audio links visible while it refreshes.

      // Merge server + local exams (server takes precedence)
      const examMap = new Map<string, ExamLesson>();
      localExams
        .filter((exam) => !deletedSet.has(exam.id))
        .forEach((e) => examMap.set(e.id, e));
      remoteExams
        .filter((exam) => !deletedSet.has(exam.id))
        .forEach((e) => examMap.set(e.id, sanitizeExamSections(e)));

      // Migrate older local-only exams without overwriting server versions.
      if (serverExams !== null) {
        const serverExamIds = new Set(remoteExams.map((exam) => exam.id));
        await Promise.all(
          localExams
            .filter((exam) => !deletedSet.has(exam.id) && !serverExamIds.has(exam.id))
            .map((exam) => saveServerCustomExam(exam))
        );
      }

      const mergedExams = Array.from(examMap.values());

      setCustomExams(mergedExams);
      setDeletedExamIds(mergedDeleted);

      // Keep localStorage in sync
      try {
        localStorage.setItem(CUSTOM_EXAMS_STORAGE_KEY, JSON.stringify(mergedExams));
        localStorage.setItem('hsk_deleted_exam_ids', JSON.stringify(mergedDeleted));
      } catch (e) {}
    }

    initData();
  }, []);

  // Keep an already-open student page current after the teacher publishes an
  // edit from another browser or device. Apps Script is the shared source of
  // truth; the local cache is only used when the remote read is unavailable.
  useEffect(() => {
    if (activeTab !== 'STUDENT') return;

    // Every open student page hits Apps Script here, and each read scans the
    // whole lesson folder. Polling too often made submissions fail while the
    // script was busy, so refresh at most every few minutes and only when the
    // page is visible.
    const MIN_REFRESH_GAP_MS = 2 * 60_000;
    let cancelled = false;
    let lastRefreshAt = 0;
    let refreshing = false;
    const refreshExamCatalog = async () => {
      if (refreshing || document.visibilityState === 'hidden') return;
      if (lastRefreshAt && Date.now() - lastRefreshAt < MIN_REFRESH_GAP_MS) return;
      refreshing = true;
      lastRefreshAt = Date.now();
      const serverExams = await fetchServerCustomExams().finally(() => {
        refreshing = false;
      });
      if (cancelled || serverExams === null) return;

      const refreshedExams = serverExams.map((exam) => sanitizeExamSections(exam));
      setCustomExams(refreshedExams);
      try {
        localStorage.setItem(CUSTOM_EXAMS_STORAGE_KEY, JSON.stringify(refreshedExams));
      } catch (error) {
        console.warn('Failed to refresh cached exams locally:', error);
      }
    };

    void refreshExamCatalog();
    window.addEventListener('focus', refreshExamCatalog);
    const refreshTimer = window.setInterval(refreshExamCatalog, 5 * 60_000);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshExamCatalog);
      window.clearInterval(refreshTimer);
    };
  }, [activeTab]);

  // Save custom exam handler
  const handleSaveCustomExam = async (rawExam: ExamLesson): Promise<boolean> => {
    const newExam = sanitizeExamSections(rawExam);

    // Save to server
    const savedToSharedStorage = await saveServerCustomExam(newExam);

    setCustomExams((prev) => {
      const idx = prev.findIndex((e) => e.id === newExam.id);
      let updated: ExamLesson[];
      if (idx !== -1) {
        updated = [...prev];
        updated[idx] = newExam;
      } else {
        updated = [newExam, ...prev];
      }
      try {
        localStorage.setItem(CUSTOM_EXAMS_STORAGE_KEY, JSON.stringify(updated));
      } catch (err) {
        console.error('Failed to save custom exams locally:', err);
      }
      return updated;
    });

    // Remove from deleted list if re-saved
    setDeletedExamIds((prev) => {
      const updated = prev.filter((id) => id !== newExam.id);
      try {
        localStorage.setItem('hsk_deleted_exam_ids', JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });

    return savedToSharedStorage;
  };

  // Delete custom exam handler
  const handleDeleteCustomExam = async (examId: string) => {
    const deletedRemotely = await deleteServerCustomExam(examId);
    if (!deletedRemotely) {
      console.error('Failed to delete custom exam from shared storage:', examId);
      return false;
    }

    setCustomExams((prev) => {
      const updated = prev.filter((e) => e.id !== examId);
      try {
        localStorage.setItem(CUSTOM_EXAMS_STORAGE_KEY, JSON.stringify(updated));
      } catch (err) {
        console.error('Failed to delete custom exam locally:', err);
      }
      return updated;
    });

    setDeletedExamIds((prev) => {
      const updated = Array.from(new Set([...prev, examId]));
      try {
        localStorage.setItem('hsk_deleted_exam_ids', JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });

    return true;
  };

  const handleNavigateToResult = (submissionId: string) => {
    setLookupSubmissionId(submissionId);
    setActiveTab('LOOKUP');
  };

  return (
    <div className="min-h-screen bg-slate-100/70 font-sans text-slate-800 flex flex-col selection:bg-teal-100 selection:text-teal-900">
      <Header activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {activeTab === 'STUDENT' && (
          <StudentExamForm
            customExams={customExams}
            deletedExamIds={deletedExamIds}
            onSuccessNavigateToResult={handleNavigateToResult}
          />
        )}

        {activeTab === 'TEACHER' && (
          <TeacherPortal
            customExams={customExams}
            deletedExamIds={deletedExamIds}
            onSaveCustomExam={handleSaveCustomExam}
            onDeleteCustomExam={handleDeleteCustomExam}
          />
        )}

        {activeTab === 'LOOKUP' && (
          <ResultLookup initialSubmissionId={lookupSubmissionId} customExams={customExams} />
        )}

        {activeTab === 'SETUP' && <GasSetupModal />}
      </main>

      <footer className="bg-white border-t border-slate-200 py-6 mt-12 text-center text-xs text-slate-500 space-y-1">
        <p className="font-bold text-slate-800 text-sm">
          Hệ Thống Bài Tập & Luyện Nói HSK
        </p>
        <p className="font-medium text-slate-500 text-xs">
          Học tiếng Trung cùng Thanh Bình + Thanh Tùng nhé
        </p>
      </footer>
    </div>
  );
}
