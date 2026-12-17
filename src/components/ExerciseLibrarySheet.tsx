import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { UserProfile } from '../types';
import { techniqueExerciseById } from '../lib/exerciseTechnique';
import { hapticSelect } from '../lib/telegram';
import { ExerciseLibraryPanel } from './ExerciseLibraryPanel';
import { ExerciseTechniqueSheet } from './ExerciseTechniqueSheet';

interface ExerciseLibrarySheetProps {
  isOpen: boolean;
  onClose: () => void;
  user?: UserProfile;
  onAddOneRepMaxToProgress?: (exerciseName: string, oneRepMaxKg: number) => void;
}

export const ExerciseLibrarySheet: React.FC<ExerciseLibrarySheetProps> = ({
  isOpen,
  onClose,
  user,
  onAddOneRepMaxToProgress,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedExercise = useMemo(
    () => (selectedId ? techniqueExerciseById(selectedId) : undefined),
    [selectedId],
  );

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[80] flex flex-col bg-[#081016]" role="dialog" aria-modal="true" aria-label="Библиотека упражнений">
        <div className="flex items-center justify-between gap-2 border-b border-[#1e2c3c] bg-[#0c141c] px-3 py-2.5">
          <div className="min-w-0">
            <h2 className="text-sm font-black tracking-tight text-slate-100">Библиотека упражнений</h2>
            <p className="text-[10px] text-slate-500">Техника, мышцы, риски и калькулятор 1ПМ</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#18232f] text-slate-400 hover:text-white"
            aria-label="Закрыть библиотеку упражнений"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-10">
          <ExerciseLibraryPanel
            onSelect={(id) => {
              hapticSelect();
              setSelectedId(id);
            }}
          />
        </div>
      </div>

      {selectedExercise && (
        <ExerciseTechniqueSheet
          exercise={selectedExercise}
          user={user}
          onClose={() => {
            setSelectedId(null);
            onClose();
          }}
          onBack={() => setSelectedId(null)}
          onAddOneRepMaxToProgress={onAddOneRepMaxToProgress}
        />
      )}
    </>
  );
};
