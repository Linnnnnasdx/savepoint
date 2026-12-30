import { XBOX_MOCK_GAMES } from '../fixtures/xboxMock.js';
import type {
  PlatformAchievementInput,
  PlatformGameInput,
} from '../types.js';
import {
  ConnectorError,
  type ConnectorAchievementsResult,
  type ConnectorLibraryResult,
  type PlatformConnector,
  type ResolveHandleResult,
} from './types.js';

export interface XboxConnectorOptions {
  openXblApiKey?: string;
  gamertag?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface OpenXblSearchPerson {
  xuid?: string;
  gamertag?: string;
  modernGamertag?: string;
  modernGamertagSuffix?: string;
  uniqueModernGamertag?: string;
  displayName?: string;
}

interface OpenXblProfileUser {
  id?: string;
  settings?: Array<{ id?: string; value?: string }>;
}

interface OpenXblSearchResponse {
  people?: OpenXblSearchPerson[];
  profileUsers?: OpenXblProfileUser[];
}

interface OpenXblTitleItem {
  titleId?: string | number;
  name?: string;
  type?: string;
  displayImage?: string;
  titleHistory?: {
    lastTimePlayed?: string;
  };
  achievement?: {
    currentAchievements?: number;
    totalAchievements?: number;
    currentGamerscore?: number;
    totalGamerscore?: number;
    progressPercentage?: number;
  };
}

interface OpenXblTitleHistoryResponse {
  xuid?: string;
  titles?: OpenXblTitleItem[];
}

interface OpenXblAchievementItem {
  id?: string | number;
  name?: string;
  description?: string;
  lockedDescription?: string;
  progressState?: string;
  mediaAssets?: Array<{ name?: string; type?: string; url?: string }>;
  progression?: {
    timeUnlocked?: string;
  };
  rewards?: Array<{
    name?: string;
    type?: string;
    value?: string | number;
  }>;
}

interface OpenXblTitleAchievementsResponse {
  achievements?: OpenXblAchievementItem[];
}

const OPENXBL_API_BASE = 'https://api.xbl.io';

function extractMatchedXuid(
  response: OpenXblSearchResponse,
  targetGamertag: string,
): string | null {
  const targetLower = targetGamertag.trim().toLowerCase();

  for (const person of response.people ?? []) {
    if (!person.xuid) {
      continue;
    }
    const candidates = [
      person.gamertag,
      person.uniqueModernGamertag,
      person.modernGamertag,
      person.displayName,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase());

    if (candidates.includes(targetLower)) {
      return String(person.xuid);
    }
  }

  for (const user of response.profileUsers ?? []) {
    if (!user.id) {
      continue;
    }
    const gtSetting = (user.settings ?? []).find(
      (s) => s.id === 'Gamertag' || s.id === 'ModernGamertag',
    );
    if (gtSetting?.value && gtSetting.value.trim().toLowerCase() === targetLower) {
      return String(user.id);
    }
  }

  return null;
}

function parseIsoDateOrNull(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('0001-01-01')) {
    return null;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

function extractGamerscoreLabel(ach: OpenXblAchievementItem): string | null {
  const reward = (ach.rewards ?? []).find(
    (r) => (r.type ?? '').toLowerCase() === 'gamerscore',
  );
  if (!reward || reward.value === undefined || reward.value === null) {
    return null;
  }
  const raw = String(reward.value).trim();
  if (!raw) {
    return null;
  }
  return raw.toUpperCase().endsWith('G') ? raw.toUpperCase() : `${raw}G`;
}

export class XboxConnector implements PlatformConnector {
  readonly platform = 'xbox' as const;
  readonly recentAchievementBatchLimit = 5;
  readonly achievementFetchConcurrency = 2;

  private readonly openXblApiKey: string;
  private readonly gamertag: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly xuidCache = new Map<string, string>();

  constructor(options: XboxConnectorOptions = {}) {
    this.openXblApiKey = (options.openXblApiKey ?? '').trim();
    this.gamertag = (options.gamertag ?? '').trim();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  private get hasServiceKey(): boolean {
    return this.openXblApiKey.length > 0;
  }

  private get hasLiveCredentials(): boolean {
    return this.openXblApiKey.length > 0 && this.gamertag.length > 0;
  }

  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  } {
    const achievementsByExternalId = new Map<string, PlatformAchievementInput[]>();
    const games: PlatformGameInput[] = XBOX_MOCK_GAMES.map((item) => {
      achievementsByExternalId.set(item.external_id, item.achievements);
      return {
        source_platform: 'xbox',
        external_id: item.external_id,
        title: item.title,
        cover_url: item.cover_url,
        default_play_status: item.default_play_status,
        playtime_minutes: item.playtime_minutes,
        last_played_at: item.last_played_at,
      };
    });
    return { games, achievementsByExternalId };
  }

  private async resolveXuidByGamertag(targetGamertag: string): Promise<string | null> {
    const cacheKey = targetGamertag.trim().toLowerCase();
    const cached = this.xuidCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const encoded = encodeURIComponent(targetGamertag.trim());
    const data = await this.fetchOpenXbl<OpenXblSearchResponse>(
      `/v2/search/${encoded}`,
      { allowNotFound: true },
    );
    if (!data) {
      return null;
    }

    const xuid = extractMatchedXuid(data, targetGamertag);
    if (!xuid) {
      return null;
    }

    this.xuidCache.set(cacheKey, xuid);
    return xuid;
  }

  async resolveHandle(handle: string): Promise<ResolveHandleResult> {
    const trimmed = handle.trim();
    if (!this.hasServiceKey) {
      return {
        platform: 'xbox',
        handle: trimmed,
        external_account_id: null,
        privacy_status: 'mock',
        message: 'OPENXBL_API_KEY 未設定，目前處於 Mock 降級模式。',
      };
    }

    const xuid = await this.resolveXuidByGamertag(trimmed);
    if (!xuid) {
      return {
        platform: 'xbox',
        handle: trimmed,
        external_account_id: null,
        privacy_status: 'not_found',
        message: `XBOX_USER_NOT_FOUND：找不到完全符合「${trimmed}」的 Xbox Gamertag。`,
      };
    }

    const history = await this.fetchOpenXbl<OpenXblTitleHistoryResponse>(
      `/v2/player/titleHistory/${encodeURIComponent(xuid)}`,
      { allowForbiddenAsPrivate: true },
    );

    if (!history) {
      return {
        platform: 'xbox',
        handle: trimmed,
        external_account_id: xuid,
        privacy_status: 'private',
        message:
          '已找到 Xbox 帳號，但檔案隱私拒絕存取。請至 Xbox 隱私設定將「其他人可以看到您的遊戲和應用程式歷程記錄」設為「所有人」。',
      };
    }

    const gameTitles = (history.titles ?? []).filter(
      (t) => !t.type || t.type.toLowerCase() === 'game',
    );
    if (gameTitles.length === 0) {
      return {
        platform: 'xbox',
        handle: trimmed,
        external_account_id: xuid,
        privacy_status: 'private',
        message:
          '已找到 Xbox 帳號，但遊戲歷程記錄為空或設為私密。請至 Xbox 隱私設定將「遊戲記錄」設為「所有人」。',
      };
    }

    return {
      platform: 'xbox',
      handle: trimmed,
      external_account_id: xuid,
      privacy_status: 'ok',
      message: `已成功解析 Xbox Gamertag 並讀取公開遊戲紀錄（共 ${gameTitles.length} 款遊戲）。`,
    };
  }

  async fetchLibrary(): Promise<ConnectorLibraryResult> {
    if (!this.hasLiveCredentials) {
      const mock = this.getMockLibrary();
      return {
        games: mock.games,
        mode: 'mock',
        status: 'mock',
        message:
          'OPENXBL_API_KEY or XBOX_GAMERTAG not configured; loaded Xbox Series S mock fixture',
      };
    }

    const xuid = await this.resolveXuidByGamertag(this.gamertag);
    if (!xuid) {
      throw new ConnectorError(
        'error',
        `XBOX_USER_NOT_FOUND：找不到公開 Xbox Gamertag「${this.gamertag}」，請確認拼字是否完全一致。`,
        'XBOX_USER_NOT_FOUND',
      );
    }

    const history = await this.fetchOpenXbl<OpenXblTitleHistoryResponse>(
      `/v2/player/titleHistory/${encodeURIComponent(xuid)}`,
      { allowForbiddenAsPrivate: true },
    );

    const rawTitles = (history?.titles ?? []).filter(
      (t) => t.titleId !== undefined && (!t.type || t.type.toLowerCase() === 'game'),
    );

    if (!history || rawTitles.length === 0) {
      throw new ConnectorError(
        'error',
        `Xbox 帳號「${this.gamertag}」無法讀取遊戲歷程記錄（可能設為私密或無公開紀錄）。請至 Xbox 隱私設定將「遊戲記錄」設為「所有人」。`,
        'XBOX_PROFILE_PRIVATE',
      );
    }

    const games: PlatformGameInput[] = rawTitles.map((item) => {
      const progress = item.achievement?.progressPercentage ?? 0;
      const currentAch = item.achievement?.currentAchievements ?? 0;
      const defaultStatus =
        progress >= 100 ? 'mastered' : currentAch > 0 ? 'playing' : 'backlog';

      return {
        source_platform: 'xbox',
        external_id: String(item.titleId),
        title: item.name?.trim() || `Xbox Title ${item.titleId}`,
        cover_url: item.displayImage?.trim() || null,
        default_play_status: defaultStatus,
        playtime_minutes: null,
        last_played_at: parseIsoDateOrNull(item.titleHistory?.lastTimePlayed),
      };
    });

    return {
      games,
      mode: 'live',
      status: 'ok',
      message: `Synced ${games.length} Xbox titles for ${this.gamertag}`,
    };
  }

  async fetchGameAchievements(
    externalGameId: string,
  ): Promise<ConnectorAchievementsResult> {
    if (!this.hasLiveCredentials) {
      const mock = this.getMockLibrary();
      return {
        achievements: mock.achievementsByExternalId.get(externalGameId) ?? [],
        mode: 'mock',
      };
    }

    const xuid = await this.resolveXuidByGamertag(this.gamertag);
    if (!xuid) {
      throw new ConnectorError(
        'error',
        `XBOX_USER_NOT_FOUND：找不到公開 Xbox Gamertag「${this.gamertag}」。`,
        'XBOX_USER_NOT_FOUND',
      );
    }

    const response = await this.fetchOpenXbl<OpenXblTitleAchievementsResponse>(
      `/v2/achievements/player/${encodeURIComponent(xuid)}/title/${encodeURIComponent(externalGameId)}`,
      { allowNotFound: true },
    );

    const items = response?.achievements ?? [];
    const achievements: PlatformAchievementInput[] = items.map((ach) => {
      const isUnlocked = (ach.progressState ?? '').toLowerCase() === 'achieved';
      const iconAsset =
        (ach.mediaAssets ?? []).find((m) => (m.type ?? '').toLowerCase() === 'icon') ??
        ach.mediaAssets?.[0];
      const description = isUnlocked
        ? (ach.description ?? '')
        : (ach.lockedDescription || ach.description || '');

      return {
        external_id: String(ach.id ?? ach.name ?? 'unknown'),
        title: ach.name?.trim() || `Achievement ${ach.id ?? ''}`.trim(),
        description,
        icon_url: iconAsset?.url?.trim() || null,
        is_unlocked: isUnlocked,
        unlocked_at: isUnlocked
          ? parseIsoDateOrNull(ach.progression?.timeUnlocked)
          : null,
        tier_or_points: extractGamerscoreLabel(ach),
      };
    });

    return {
      achievements,
      mode: 'live',
    };
  }

  private async fetchOpenXbl<T>(
    path: string,
    options: { allowNotFound?: boolean; allowForbiddenAsPrivate?: boolean } = {},
  ): Promise<T | null> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${OPENXBL_API_BASE}${path}`, {
        method: 'GET',
        headers: {
          'X-Authorization': this.openXblApiKey,
          Accept: 'application/json',
          'Accept-Language': 'zh-TW',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ConnectorError(
        'error',
        `OpenXBL API 請求失敗：${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (response.status === 401) {
      throw new ConnectorError(
        'auth_expired',
        'OpenXBL API Key 無效或已過期（HTTP 401）',
        'XBOX_AUTH_EXPIRED',
      );
    }
    if (response.status === 403) {
      if (options.allowForbiddenAsPrivate) {
        return null;
      }
      throw new ConnectorError(
        'auth_expired',
        'OpenXBL API 授權被拒（HTTP 403）',
        'XBOX_AUTH_EXPIRED',
      );
    }
    if (response.status === 429) {
      throw new ConnectorError(
        'rate_limited',
        'OpenXBL API 觸發限流（HTTP 429，請留意每小時 150 次免費額度）',
        'XBOX_RATE_LIMITED',
      );
    }
    if (response.status === 404 && options.allowNotFound) {
      return null;
    }
    if (!response.ok) {
      throw new ConnectorError(
        'error',
        `OpenXBL API 回傳異常狀態碼 HTTP ${response.status}`,
      );
    }

    return (await response.json()) as T;
  }
}
