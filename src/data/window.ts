import { fromLocal } from '../domain/time';

/** The demo covers calendar 2026 up to a snapshot taken at 17:30 Eastern on Wednesday 30 December. */
export const DATA_FIRST_DAY = '2026-01-01';
export const DATA_LAST_DAY = '2026-12-30';
export const AS_OF = fromLocal(Date.UTC(2026, 11, 30, 17, 30));
export const SEED = 20261230;
