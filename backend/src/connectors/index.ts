import type { AppConfig } from '../config.js';
import type { Platform } from '../types.js';
import { PsnConnector } from './psnConnector.js';
import { SteamConnector } from './steamConnector.js';
import type { PlatformConnector } from './types.js';
import { XboxConnector } from './xboxConnector.js';

export type ConnectorRegistry = Record<Platform, PlatformConnector>;

export function createConnectors(config: AppConfig): ConnectorRegistry {
  return {
    steam: new SteamConnector({
      apiKey: config.STEAM_API_KEY,
      steamId: config.STEAM_ID,
    }),
    psn: new PsnConnector({
      npssoToken: config.PSN_NPSSO,
      onlineId: config.PSN_ONLINE_ID,
    }),
    xbox: new XboxConnector({
      openXblApiKey: config.OPENXBL_API_KEY,
      gamertag: config.XBOX_GAMERTAG,
    }),
  };
}
