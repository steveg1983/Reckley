/**
 * Where `invoke` comes from, and the only thing in this program that knows.
 *
 * `window.__TAURI__`, put there by `withGlobalTauri` in `tauri.conf.json`, and
 * NOT from `@tauri-apps/api`. Installing that package would mean Vercel's build
 * container fetching a desktop dependency on every deploy of the web app — the
 * objection `crates/Cargo.toml` makes about Rust, one ecosystem along.
 *
 * The global is read through a guard rather than a cast, because a renderer that
 * assumed it was there would fail with `undefined is not a function` in a window
 * with no console open. The guard's other job is the browser case: this bundle
 * can be opened by an ordinary browser — it is a directory of files — and the
 * honest answer there is a sentence, not silence.
 */

import type { Invoke } from '../services/local/coreTransport';

/**
 * The shell's `invoke`, or `null` when this page is not running inside the app.
 *
 * A function rather than a constant because it reads the window, and a module
 * that read the window at import time would answer for whichever moment it
 * happened to be imported in.
 */
export const tauriInvoke = (): Invoke | null => {
  const invoke = shellFunction();
  return invoke === null ? null : (invoke as Invoke);
};

const shellFunction = (): CallableFunction | null => {
  const candidate = '__TAURI__' in window ? window.__TAURI__ : null;
  if (typeof candidate !== 'object' || candidate === null) return null;
  const core = (candidate as { core?: unknown }).core;
  if (typeof core !== 'object' || core === null) return null;
  const invoke = (core as { invoke?: unknown }).invoke;
  return typeof invoke === 'function' ? invoke : null;
};

/** Send the shell a file, with what is said about it. */
export type SendFile = (command: string, bytes: Uint8Array, facts: Record<string, string>) => Promise<unknown>;

/**
 * `invoke` with a file for its body. The bytes go as they are, because written
 * out as JSON they would be four times the size. What is said about them goes
 * in a header, and a header holds plain ASCII only, so a name in any other
 * letters is escaped the way JSON itself allows.
 */
export const tauriSendFile = (): SendFile | null => {
  const invoke = shellFunction();
  if (invoke === null) return null;
  const send = invoke as (
    command: string,
    bytes: Uint8Array,
    options: { headers: Record<string, string> }
  ) => Promise<unknown>;
  return (command, bytes, facts) =>
    send(command, bytes, {
      headers: {
        facts: JSON.stringify(facts).replace(
          /[\u007f-\uffff]/g,
          letter => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`
        )
      }
    });
};
