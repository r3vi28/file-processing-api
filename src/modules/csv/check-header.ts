export interface HeaderProblems {
  missing: string[];
  duplicated: string[];
}

export function checkHeader(
  columns: string[],
  presetColumns: readonly string[],
): HeaderProblems {
  const missing: string[] = [];
  const duplicated: string[] = [];

  const seen = new Set<string>();
  const repeated = new Set<string>();

  for (const col of columns) {
    if (seen.has(col)) {
      repeated.add(col);
    }

    seen.add(col);
  }

  for (const col of presetColumns) {
    if (!seen.has(col)) {
      missing.push(col);
    } else if (repeated.has(col)) {
      duplicated.push(col);
    }
  }

  return {
    missing,
    duplicated,
  };
}
