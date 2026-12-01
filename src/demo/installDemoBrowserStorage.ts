/**
 * Imported for its effect, FIRST, by `main.tsx`.
 *
 * Imports are evaluated in the order they are written, before any statement
 * of the importing module. So the only way to act before another module's
 * top-level code reads `localStorage` is to be a module, imported ahead of it.
 * See `demoBrowserStorage` for what is installed and why.
 */
import { installDemoBrowserStorage } from './demoBrowserStorage';

installDemoBrowserStorage(import.meta.env);
