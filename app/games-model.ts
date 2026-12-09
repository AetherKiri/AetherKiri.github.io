import { runtimes } from "./runtimes";
import records from "./games-catalog.json";

export type Language = "zh" | "en";
export type Level = "flow" | "smoke";

export type Game = {
  title: string;
  zh?: string;
  en?: string;
  edition?: Record<Language, string>;
  checks: Partial<Record<Level, string[]>>;
  aliases?: string[];
  resource: string | null;
};

export const gamesByEngine: Record<string, Game[]> = records;
export const engines = [...runtimes].sort((a, b) => a.name.localeCompare(b.name, "en"));
export const testedEngineCount = Object.keys(gamesByEngine).length;
export const games = Object.values(gamesByEngine).flat();
export const platforms = Array.from(new Set(games.flatMap(game => Object.values(game.checks).flat()))).sort();

const engineAliases: Record<string, string[]> = {
  "KiriKiri / KiriKiri2": ["吉里吉里", "KRKR2", "KRKRZ"],
  "ADV Player HD": ["AdvHD"],
  "N2System": ["Nitroplus System 2"],
};

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, "");
}

export function filterGames(query: string, engine: string, platform: string, level: Level | "") {
  const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
  return engines.filter(runtime => !engine || runtime.name === engine).map(({ name, tag }) => {
    const entries = (gamesByEngine[name] ?? []).filter(game => {
      const checks = level ? game.checks[level] ?? [] : Object.values(game.checks).flat();
      if (!checks.length || (platform && !checks.includes(platform))) return false;
      const fields = [
        name, tag, ...(engineAliases[name] ?? []),
        game.title, game.zh, game.en, ...(game.aliases ?? []),
        game.edition?.zh, game.edition?.en,
      ].map(value => normalize(value ?? ""));
      return terms.every(term => fields.some(field => field.includes(term)));
    });
    return { name, entries };
  }).filter(group => group.entries.length > 0);
}
