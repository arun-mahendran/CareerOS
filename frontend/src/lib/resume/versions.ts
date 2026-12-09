export type ResumeHistoryRecord = {
  id: string;
  title: string;
  updated_at: string;
  data: { studio?: { sourceResumeId: string; version: number } } | null;
};

export type ResumeHistoryEntry<T extends ResumeHistoryRecord = ResumeHistoryRecord> = {
  record: T;
  version: number | null;
};

export function buildResumeVersionHistory<T extends ResumeHistoryRecord>(
  records: T[],
  sourceId: string,
): ResumeHistoryEntry<T>[] {
  const history = records
    .filter((record) => record.id === sourceId || record.data?.studio?.sourceResumeId === sourceId)
    .sort((left, right) => {
      if (left.id === sourceId) return right.id === sourceId ? 0 : -1;
      if (right.id === sourceId) return 1;
      const versionDifference =
        (left.data?.studio?.version ?? 1) - (right.data?.studio?.version ?? 1);
      return (
        versionDifference ||
        left.updated_at.localeCompare(right.updated_at) ||
        left.id.localeCompare(right.id)
      );
    });
  const sourceExists = history.some((record) => record.id === sourceId);
  return history.map((record, index) => ({
    record,
    version: record.id === sourceId ? null : index + (sourceExists ? 1 : 2),
  }));
}

export function nextResumeVersion(history: ResumeHistoryEntry[]) {
  return history.reduce((highest, entry) => Math.max(highest, entry.version ?? 1), 1) + 1;
}

export function resumeVersionTitle(title: string, version: number | null) {
  if (version === null) return title;
  return `${title.replace(/ · v\d+$/, "")} · v${version}`;
}
