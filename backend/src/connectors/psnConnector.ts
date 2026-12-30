import {
  exchangeAccessCodeForAuthTokens,
  exchangeNpssoForAccessCode,
  exchangeRefreshTokenForAuthTokens,
  getTitleTrophies,
  getUserPlayedGames,
  getUserTitles,
  getUserTrophiesEarnedForTitle,
  makeUniversalSearch,
  type AuthorizationPayload,
  type AuthTokensResponse,
  type SocialAccountResult,
  type TitleTrophiesResponse,
  type UniversalSearchResponse,
  type UserPlayedGamesResponse,
  type UserTitlesResponse,
  type UserTrophiesEarnedForTitleResponse,
} from 'psn-api';
import { PSN_MOCK_GAMES } from '../fixtures/psnMock.js';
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

export interface PsnApiAdapter {
  exchangeNpssoForAccessCode: (npssoToken: string) => Promise<string>;
  exchangeAccessCodeForAuthTokens: (
    accessCode: string,
  ) => Promise<AuthTokensResponse>;
  exchangeRefreshTokenForAuthTokens: (
    refreshToken: string,
  ) => Promise<AuthTokensResponse>;
  makeUniversalSearch: (
    authorization: AuthorizationPayload,
    searchTerm: string,
    domain: 'SocialAllAccounts',
  ) => Promise<UniversalSearchResponse<SocialAccountResult>>;
  getUserTitles: (
    authorization: AuthorizationPayload,
    accountId: string,
    options?: { limit?: number; offset?: number },
  ) => Promise<UserTitlesResponse>;
  getUserPlayedGames: (
    authorization: AuthorizationPayload,
    accountId: string,
    options?: { limit: number; offset: number },
  ) => Promise<UserPlayedGamesResponse>;
  getTitleTrophies: (
    authorization: AuthorizationPayload,
    npCommunicationId: string,
    trophyGroupId: string,
    options?: { npServiceName?: 'trophy' | 'trophy2'; limit?: number; offset?: number },
  ) => Promise<TitleTrophiesResponse>;
  getUserTrophiesEarnedForTitle: (
    authorization: AuthorizationPayload,
    accountId: string,
    npCommunicationId: string,
    trophyGroupId: string,
    options?: { npServiceName?: 'trophy' | 'trophy2'; limit?: number; offset?: number },
  ) => Promise<UserTrophiesEarnedForTitleResponse>;
}

export interface PsnConnectorOptions {
  npssoToken?: string;
  onlineId?: string;
  api?: PsnApiAdapter;
  now?: () => number;
}

interface CachedAuthToken {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  refreshExpiresAtMs: number;
}

const DEFAULT_PSN_API: PsnApiAdapter = {
  exchangeNpssoForAccessCode,
  exchangeAccessCodeForAuthTokens,
  exchangeRefreshTokenForAuthTokens,
  makeUniversalSearch,
  getUserTitles,
  getUserPlayedGames,
  getTitleTrophies,
  getUserTrophiesEarnedForTitle,
};

const TOKEN_REFRESH_BUFFER_MS = 60_000;

export function parseIsoDurationToMinutes(duration: string | undefined): number | null {
  if (!duration || typeof duration !== 'string') {
    return null;
  }
  const match =
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
      duration.trim(),
    );
  if (!match) {
    return null;
  }
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  const totalMinutes = Math.round(days * 1440 + hours * 60 + minutes + seconds / 60);
  return Number.isFinite(totalMinutes) ? totalMinutes : null;
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[™®©:：\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHttpStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const record = err as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'httpStatus']) {
    if (typeof record[key] === 'number') {
      return record[key];
    }
  }
  if (typeof record.response === 'object' && record.response !== null) {
    const res = record.response as Record<string, unknown>;
    if (typeof res.status === 'number') {
      return res.status;
    }
  }
  return null;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.message === 'string') {
      return record.message;
    }
    if (typeof record.error === 'object' && record.error !== null) {
      const inner = record.error as Record<string, unknown>;
      if (typeof inner.message === 'string') {
        return inner.message;
      }
    }
  }
  return String(err);
}

function extractPsnErrorCode(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'number') {
    return record.code;
  }
  if (typeof record.error === 'object' && record.error !== null) {
    const inner = record.error as Record<string, unknown>;
    if (typeof inner.code === 'number') {
      return inner.code;
    }
  }
  return null;
}

function isPsnRateLimitError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  if (status === 429) {
    return true;
  }
  const msg = extractErrorMessage(err).toLowerCase();
  return msg.includes('429') || msg.includes('rate limit') || msg.includes('too many requests');
}

function isPsnPrivacyError(err: unknown): boolean {
  const code = extractPsnErrorCode(err);
  if (code === 2240526 || code === 2107655) {
    return true;
  }
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes('not permitted by access control') ||
    msg.includes('privacy') ||
    msg.includes('profile is private')
  );
}

function isPsnAuthError(err: unknown): boolean {
  if (isPsnPrivacyError(err)) {
    return false;
  }
  const status = extractHttpStatus(err);
  if (status === 401 || status === 403) {
    return true;
  }
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('unauthorized') ||
    msg.includes('invalid_grant') ||
    msg.includes('npsso') ||
    msg.includes('expired')
  );
}

function isPsnNotFoundError(err: unknown): boolean {
  if (isPsnAuthError(err) || isPsnRateLimitError(err)) {
    return false;
  }
  const status = extractHttpStatus(err);
  if (status === 404) {
    return true;
  }
  const code = extractPsnErrorCode(err);
  if (code === 2240527) {
    return true;
  }
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('resource not found') ||
    msg.includes('not found')
  );
}

function classifyPsnError(err: unknown, context: string): ConnectorError {
  if (err instanceof ConnectorError) {
    return err;
  }
  const message = extractErrorMessage(err);
  if (isPsnRateLimitError(err)) {
    return new ConnectorError('rate_limited', `PSN API rate limited (${context}): ${message}`);
  }
  if (isPsnPrivacyError(err)) {
    return new ConnectorError(
      'error',
      `PSN 帳號獎盃或遊戲紀錄設為私密（${context}），請在 PlayStation 隱私設定中將「遊戲記錄與獎盃」設為「任何人」。`,
      'PSN_PROFILE_PRIVATE',
    );
  }
  if (isPsnAuthError(err)) {
    return new ConnectorError(
      'auth_expired',
      `PSN 認證失效或 NPSSO 已過期（${context}）：${message}`,
      'PSN_AUTH_EXPIRED',
    );
  }
  return new ConnectorError('error', `PSN API 錯誤（${context}）：${message}`);
}

export function resolvePsnServiceName(
  trophyTitlePlatform: string | undefined,
): 'trophy' | undefined {
  if (!trophyTitlePlatform) {
    return undefined;
  }
  const tokens = trophyTitlePlatform
    .toUpperCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.includes('PS5')) {
    return undefined;
  }
  return 'trophy';
}

function normalizeTrophyTier(trophyType: string | undefined): string | null {
  if (!trophyType) {
    return null;
  }
  const lower = trophyType.toLowerCase();
  if (
    lower === 'platinum' ||
    lower === 'gold' ||
    lower === 'silver' ||
    lower === 'bronze'
  ) {
    return lower;
  }
  return null;
}

export class PsnConnector implements PlatformConnector {
  readonly platform = 'psn' as const;
  readonly recentAchievementBatchLimit = 10;
  readonly achievementFetchConcurrency = 2;

  private readonly npssoToken: string;
  private readonly onlineId: string;
  private readonly api: PsnApiAdapter;
  private readonly now: () => number;

  private cachedAuth: CachedAuthToken | null = null;
  private readonly accountIdCache = new Map<string, string>();
  private readonly titlePlatformCache = new Map<string, string>();

  constructor(options: PsnConnectorOptions = {}) {
    this.npssoToken = (options.npssoToken ?? '').trim();
    this.onlineId = (options.onlineId ?? '').trim();
    this.api = options.api ?? DEFAULT_PSN_API;
    this.now = options.now ?? (() => Date.now());
  }

  private get hasServiceToken(): boolean {
    return this.npssoToken.length > 0;
  }

  private get hasLiveCredentials(): boolean {
    return this.npssoToken.length > 0 && this.onlineId.length > 0;
  }

  getMockLibrary(): {
    games: PlatformGameInput[];
    achievementsByExternalId: Map<string, PlatformAchievementInput[]>;
  } {
    const achievementsByExternalId = new Map<string, PlatformAchievementInput[]>();
    const games: PlatformGameInput[] = PSN_MOCK_GAMES.map((item) => {
      achievementsByExternalId.set(item.external_id, item.achievements);
      return {
        source_platform: 'psn',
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

  private async getAuthorization(): Promise<AuthorizationPayload> {
    const currentMs = this.now();

    if (
      this.cachedAuth &&
      this.cachedAuth.expiresAtMs - TOKEN_REFRESH_BUFFER_MS > currentMs
    ) {
      return { accessToken: this.cachedAuth.accessToken };
    }

    if (
      this.cachedAuth &&
      this.cachedAuth.refreshToken &&
      this.cachedAuth.refreshExpiresAtMs - TOKEN_REFRESH_BUFFER_MS > currentMs
    ) {
      try {
        const refreshed = await this.api.exchangeRefreshTokenForAuthTokens(
          this.cachedAuth.refreshToken,
        );
        this.storeAuthTokens(refreshed);
        return { accessToken: refreshed.accessToken };
      } catch {
        // Fall through to full NPSSO login if refresh token fails
        this.cachedAuth = null;
      }
    }

    try {
      const accessCode = await this.api.exchangeNpssoForAccessCode(this.npssoToken);
      const tokens = await this.api.exchangeAccessCodeForAuthTokens(accessCode);
      this.storeAuthTokens(tokens);
      return { accessToken: tokens.accessToken };
    } catch (err) {
      this.cachedAuth = null;
      if (isPsnRateLimitError(err)) {
        throw classifyPsnError(err, 'auth');
      }
      throw new ConnectorError(
        'auth_expired',
        `PSN NPSSO 登入失敗或已過期：${extractErrorMessage(err)}`,
        'PSN_AUTH_EXPIRED',
      );
    }
  }

  private storeAuthTokens(tokens: AuthTokensResponse): void {
    const nowMs = this.now();
    this.cachedAuth = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAtMs: nowMs + Math.max(tokens.expiresIn, 60) * 1000,
      refreshExpiresAtMs:
        nowMs + Math.max(tokens.refreshTokenExpiresIn, 300) * 1000,
    };
  }

  private async resolveAccountIdByOnlineId(
    auth: AuthorizationPayload,
    targetOnlineId: string,
  ): Promise<string | null> {
    const cacheKey = targetOnlineId.trim().toLowerCase();
    const cached = this.accountIdCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    let searchResponse: UniversalSearchResponse<SocialAccountResult>;
    try {
      searchResponse = await this.api.makeUniversalSearch(
        auth,
        targetOnlineId.trim(),
        'SocialAllAccounts',
      );
    } catch (err) {
      throw classifyPsnError(err, 'makeUniversalSearch');
    }

    const candidates: SocialAccountResult[] = [];
    for (const domain of searchResponse.domainResponses ?? []) {
      for (const result of domain.results ?? []) {
        if (result?.socialMetadata?.accountId && result?.socialMetadata?.onlineId) {
          candidates.push(result);
        }
      }
    }

    const exact = candidates.find(
      (item) => item.socialMetadata.onlineId.toLowerCase() === cacheKey,
    );
    if (!exact) {
      return null;
    }

    const accountId = exact.socialMetadata.accountId;
    this.accountIdCache.set(cacheKey, accountId);
    return accountId;
  }

  async resolveHandle(handle: string): Promise<ResolveHandleResult> {
    const trimmed = handle.trim();
    if (!this.hasServiceToken) {
      return {
        platform: 'psn',
        handle: trimmed,
        external_account_id: null,
        privacy_status: 'mock',
        message: 'PSN_NPSSO 未設定，目前處於 Mock 降級模式。',
      };
    }

    const auth = await this.getAuthorization();
    const accountId = await this.resolveAccountIdByOnlineId(auth, trimmed);
    if (!accountId) {
      return {
        platform: 'psn',
        handle: trimmed,
        external_account_id: null,
        privacy_status: 'not_found',
        message: `PSN_USER_NOT_FOUND：找不到完全符合「${trimmed}」的 PSN 公開帳號。`,
      };
    }

    try {
      const titlesResponse = await this.api.getUserTitles(auth, accountId, {
        limit: 1,
      });
      const total = titlesResponse.totalItemCount ?? titlesResponse.trophyTitles.length;
      if (total === 0 && (titlesResponse.trophyTitles ?? []).length === 0) {
        return {
          platform: 'psn',
          handle: trimmed,
          external_account_id: accountId,
          privacy_status: 'private',
          message:
            '已找到 PSN 帳號，但獎盃清單為空或設為私密。請至 PlayStation 隱私設定將「遊戲記錄」與「獎盃」設為「任何人」。',
        };
      }
      return {
        platform: 'psn',
        handle: trimmed,
        external_account_id: accountId,
        privacy_status: 'ok',
        message: `已成功解析 PSN 帳號並讀取公開獎盃清單（共 ${total} 款遊戲）。`,
      };
    } catch (err) {
      if (isPsnPrivacyError(err)) {
        return {
          platform: 'psn',
          handle: trimmed,
          external_account_id: accountId,
          privacy_status: 'private',
          message:
            '已找到 PSN 帳號，但檔案隱私拒絕存取。請至 PlayStation 隱私設定將「遊戲記錄」與「獎盃」設為「任何人」。',
        };
      }
      throw classifyPsnError(err, 'resolveHandle');
    }
  }

  async fetchLibrary(): Promise<ConnectorLibraryResult> {
    if (!this.hasLiveCredentials) {
      const mock = this.getMockLibrary();
      return {
        games: mock.games,
        mode: 'mock',
        status: 'mock',
        message: 'PSN_NPSSO or PSN_ONLINE_ID not configured; loaded PS5 mock fixture',
      };
    }

    const auth = await this.getAuthorization();
    const accountId = await this.resolveAccountIdByOnlineId(auth, this.onlineId);
    if (!accountId) {
      throw new ConnectorError(
        'error',
        `PSN_USER_NOT_FOUND：找不到公開 PSN Online ID「${this.onlineId}」，請確認拼字是否完全一致。`,
        'PSN_USER_NOT_FOUND',
      );
    }

    let titlesResponse: UserTitlesResponse;
    try {
      titlesResponse = await this.api.getUserTitles(auth, accountId, {
        limit: 200,
      });
    } catch (err) {
      throw classifyPsnError(err, 'getUserTitles');
    }

    const trophyTitles = titlesResponse.trophyTitles ?? [];
    if (trophyTitles.length === 0) {
      throw new ConnectorError(
        'error',
        `PSN 帳號「${this.onlineId}」回傳空獎盃清單，可能已設為私密。請至 PlayStation 隱私設定將「遊戲記錄」與「獎盃」設為「任何人」。`,
        'PSN_PROFILE_PRIVATE',
      );
    }

    // Optional playtime lookup; silently ignore failures due to privacy settings
    const playtimeByTitleName = new Map<string, number>();
    try {
      const played = await this.api.getUserPlayedGames(auth, accountId, {
        limit: 200,
        offset: 0,
      });
      for (const item of played.titles ?? []) {
        const minutes = parseIsoDurationToMinutes(item.playDuration);
        if (minutes !== null) {
          if (item.name) {
            playtimeByTitleName.set(normalizeTitleKey(item.name), minutes);
          }
          if (item.localizedName) {
            playtimeByTitleName.set(normalizeTitleKey(item.localizedName), minutes);
          }
        }
      }
    } catch {
      // Silently keep playtime_minutes = null when played games endpoint is restricted
    }

    const games: PlatformGameInput[] = trophyTitles.map((title) => {
      if (title.trophyTitlePlatform) {
        this.titlePlatformCache.set(
          title.npCommunicationId,
          title.trophyTitlePlatform,
        );
      }

      const earnedTotal =
        (title.earnedTrophies?.platinum ?? 0) +
        (title.earnedTrophies?.gold ?? 0) +
        (title.earnedTrophies?.silver ?? 0) +
        (title.earnedTrophies?.bronze ?? 0);

      const defaultStatus =
        title.progress >= 100
          ? 'mastered'
          : earnedTotal > 0
            ? 'playing'
            : 'backlog';

      const matchedMinutes =
        playtimeByTitleName.get(normalizeTitleKey(title.trophyTitleName)) ?? null;

      const lastPlayedAt = title.lastUpdatedDateTime
        ? new Date(title.lastUpdatedDateTime).toISOString()
        : null;

      return {
        source_platform: 'psn',
        external_id: title.npCommunicationId,
        title: title.trophyTitleName,
        cover_url: title.trophyTitleIconUrl || null,
        default_play_status: defaultStatus,
        playtime_minutes: matchedMinutes,
        last_played_at: lastPlayedAt,
      };
    });

    return {
      games,
      mode: 'live',
      status: 'ok',
      message: `Synced ${games.length} PSN titles for ${this.onlineId}`,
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

    const auth = await this.getAuthorization();
    const accountId = await this.resolveAccountIdByOnlineId(auth, this.onlineId);
    if (!accountId) {
      throw new ConnectorError(
        'error',
        `PSN_USER_NOT_FOUND：找不到公開 PSN Online ID「${this.onlineId}」。`,
        'PSN_USER_NOT_FOUND',
      );
    }

    const cachedPlatform = this.titlePlatformCache.get(externalGameId);
    if (cachedPlatform !== undefined) {
      const serviceName = resolvePsnServiceName(cachedPlatform);
      return this.fetchTitleAndEarnedTrophies(
        auth,
        accountId,
        externalGameId,
        serviceName,
      );
    }

    // Platform unknown (e.g. lazy fetch right after server restart):
    // Try PS5 (undefined) first; ONLY retry with 'trophy' on 404/Resource Not Found
    // and NEVER retry on 401/403/429.
    try {
      const result = await this.fetchTitleAndEarnedTrophies(
        auth,
        accountId,
        externalGameId,
        undefined,
      );
      this.titlePlatformCache.set(externalGameId, 'PS5');
      return result;
    } catch (err) {
      if (!isPsnNotFoundError(err)) {
        throw classifyPsnError(err, `trophies:${externalGameId}`);
      }
      const fallbackResult = await this.fetchTitleAndEarnedTrophies(
        auth,
        accountId,
        externalGameId,
        'trophy',
      );
      this.titlePlatformCache.set(externalGameId, 'PS4');
      return fallbackResult;
    }
  }

  private async fetchTitleAndEarnedTrophies(
    auth: AuthorizationPayload,
    accountId: string,
    npCommunicationId: string,
    npServiceName: 'trophy' | undefined,
  ): Promise<ConnectorAchievementsResult> {
    const callOptions = npServiceName ? { npServiceName } : undefined;

    try {
      const [titleTrophiesRes, earnedTrophiesRes] = await Promise.all([
        this.api.getTitleTrophies(auth, npCommunicationId, 'all', callOptions),
        this.api.getUserTrophiesEarnedForTitle(
          auth,
          accountId,
          npCommunicationId,
          'all',
          callOptions,
        ),
      ]);

      const earnedById = new Map(
        (earnedTrophiesRes.trophies ?? []).map((t) => [t.trophyId, t]),
      );

      const achievements: PlatformAchievementInput[] = (
        titleTrophiesRes.trophies ?? []
      ).map((trophy) => {
        const earned = earnedById.get(trophy.trophyId);
        const isUnlocked = Boolean(earned?.earned);
        const unlockedAt =
          isUnlocked && earned?.earnedDateTime
            ? new Date(earned.earnedDateTime).toISOString()
            : null;

        return {
          external_id: String(trophy.trophyId),
          title: trophy.trophyName?.trim() || `Trophy #${trophy.trophyId}`,
          description: trophy.trophyDetail ?? '',
          icon_url: trophy.trophyIconUrl || null,
          is_unlocked: isUnlocked,
          unlocked_at: unlockedAt,
          tier_or_points: normalizeTrophyTier(
            earned?.trophyType ?? trophy.trophyType,
          ),
        };
      });

      return {
        achievements,
        mode: 'live',
      };
    } catch (err) {
      if (isPsnNotFoundError(err)) {
        throw err;
      }
      throw classifyPsnError(err, `trophies:${npCommunicationId}`);
    }
  }
}
