import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DB_PATH: z.string().min(1).default('./data/savepoint.sqlite'),
  STEAM_API_KEY: z.string().optional().default(''),
  STEAM_ID: z.string().optional().default(''),
  PSN_NPSSO: z.string().optional().default(''),
  PSN_ONLINE_ID: z.string().optional().default(''),
  OPENXBL_API_KEY: z.string().optional().default(''),
  XBOX_GAMERTAG: z.string().optional().default(''),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);
  return {
    ...parsed,
    STEAM_API_KEY: parsed.STEAM_API_KEY.trim(),
    STEAM_ID: parsed.STEAM_ID.trim(),
    PSN_NPSSO: parsed.PSN_NPSSO.trim(),
    PSN_ONLINE_ID: parsed.PSN_ONLINE_ID.trim(),
    OPENXBL_API_KEY: parsed.OPENXBL_API_KEY.trim(),
    XBOX_GAMERTAG: parsed.XBOX_GAMERTAG.trim(),
  };
}
