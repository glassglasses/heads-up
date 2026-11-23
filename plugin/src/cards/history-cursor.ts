export interface HistoryCursor {
  position(total: number): number | null;
  older(total: number): number | null;
  newer(total: number): number | null;
  reset(): void;
}

export function createHistoryCursor(): HistoryCursor {
  let index: number | null = null;
  const clamp = (total: number) => {
    if (index !== null && index >= total) index = total > 0 ? total - 1 : null;
    return index;
  };
  return {
    position: clamp,
    older(total) {
      clamp(total);
      if (total === 0) return null;
      index = index === null ? 0 : Math.min(index + 1, total - 1);
      return index;
    },
    newer(total) {
      clamp(total);
      if (index === null) return null;
      index = index === 0 ? null : index - 1;
      return clamp(total);
    },
    reset() {
      index = null;
    },
  };
}
