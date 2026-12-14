/** Под-вкладки раздела «Режим»: нужны для прямых переходов из «Сегодня». */
export type NutritionSubTab = 'calories' | 'meals' | 'micros' | 'sleep';

export interface NutritionOpenRequest {
  subTab: NutritionSubTab;
  /** Сразу открыть форму добавления еды. */
  addFood?: boolean;
  nonce: number;
}
