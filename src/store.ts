// The one small file all VS Code windows share, and the lock that guards requests.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseSharedState } from './parse';
import { SharedState } from './types';

/** Longer than the slowest possible check (Keychain prompt plus request). */
export const STALE_LOCK_MS = 90_000;

export class Store {
  private readonly file: string;
  private readonly lockFile: string;

  constructor(private readonly dir: string) {
    this.file = path.join(dir, 'state.json');
    this.lockFile = path.join(dir, 'state.lock');
  }

  load(): SharedState {
    try {
      return parseSharedState(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch {
      return parseSharedState(undefined);
    }
  }

  /** Writes a temp file and renames it, so readers never see half a file. */
  save(state: SharedState): boolean {
    const temp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(state));
      for (let attempt = 1; ; attempt++) {
        try {
          fs.renameSync(temp, this.file);
          return true;
        } catch (error) {
          // Windows refuses the rename while another window is reading the file.
          if (attempt >= 5) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        }
      }
    } catch {
      try {
        fs.unlinkSync(temp);
      } catch {
        // Nothing to clean up.
      }
      return false;
    }
  }

  /** Returns a release function, or null when another window holds the lock. */
  tryLock(): (() => void) | null {
    const owner = `${process.pid}-${Math.random().toString(36).slice(2)}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(this.lockFile, owner, { flag: 'wx' });
        return () => {
          try {
            if (fs.readFileSync(this.lockFile, 'utf8') === owner) fs.unlinkSync(this.lockFile);
          } catch {
            // Already gone.
          }
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return null;
        try {
          // Left behind by a window that closed or crashed.
          if (Math.abs(Date.now() - fs.statSync(this.lockFile).mtimeMs) <= STALE_LOCK_MS) return null;
          fs.unlinkSync(this.lockFile);
        } catch {
          // It went away on its own. Try once more.
        }
      }
    }
    return null;
  }
}
