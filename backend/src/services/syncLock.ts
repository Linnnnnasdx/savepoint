import type { Platform } from '../types.js';

export class SyncLockError extends Error {
  constructor(public readonly platform: Platform) {
    super(`Sync is already in progress for platform: ${platform}`);
    this.name = 'SyncLockError';
  }
}

export class SyncLock {
  private readonly activePlatforms = new Set<Platform>();

  isLocked(platform: Platform): boolean {
    return this.activePlatforms.has(platform);
  }

  async withLock<T>(platform: Platform, task: () => Promise<T>): Promise<T> {
    if (this.activePlatforms.has(platform)) {
      throw new SyncLockError(platform);
    }
    this.activePlatforms.add(platform);
    try {
      return await task();
    } finally {
      this.activePlatforms.delete(platform);
    }
  }
}
