export {
  APP_VERSION,
  SCHEMA_VERSION,
  createSaveEnvelope,
  migrateSaveEnvelope,
  validateGameState,
  type ValidationResult,
} from './migrations';
export {
  SAVE_STORAGE_KEY,
  autosaveGameState,
  clearAutosave,
  exportSaveJson,
  importSaveJson,
  loadAutosavedGameState,
  type StorageLike,
} from './storage';
