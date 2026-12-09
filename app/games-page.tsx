"use client";

import { useEffect, useState } from "react";
import { engines, filterGames, games, gamesByEngine, platforms, testedEngineCount, type Language, type Level } from "./games-model";
import { sitePath } from "./site-path";
import "./download.css";
import "./games.css";

const copy = {
  zh: {
    heading: "支持的引擎与游戏", skip: "跳转到游戏目录", home: "返回首页",
    summary: (n: number, e: number) => `收录 ${n} 款经过验证的游戏，按 ${e} 种实测引擎分类。`,
    query: "搜索游戏", placeholder: "输入游戏名、别名或引擎", engine: "引擎", platform: "验证平台",
    level: "验证范围", all: "全部", reset: "清除筛选", flow: "流程验证", smoke: "启动验证",
    count: (n: number, e: number) => `${n} 款游戏 · ${e} 种引擎`,
    noRecords: "本目录暂未收录该引擎的游戏记录。", empty: "没有找到匹配的游戏", hint: "试试其他游戏名，或清除筛选重新查看全部游戏。",
    resource: "资源详情", unavailable: "暂无对应版本资源页", scope: "启动验证涵盖启动、初始界面和输入。流程验证另覆盖存读档或场景切换等具体操作。资源链接打开对应版本的详情页。",
    source: "查看实测记录", nexas: "NeXAS 实测记录",
  },
  en: {
    heading: "Supported engines and games", skip: "Skip to game catalog", home: "Back home",
    summary: (n: number, e: number) => `Browse ${n} tested games grouped by ${e} engines.`,
    query: "Search games", placeholder: "Game title, alias or engine", engine: "Engine", platform: "Tested platform",
    level: "Test coverage", all: "All", reset: "Clear filters", flow: "Flow tested", smoke: "Launch tested",
    count: (n: number, e: number) => `${n} ${n === 1 ? "game" : "games"} · ${e} ${e === 1 ? "engine" : "engines"}`,
    noRecords: "This catalog has no game records for this engine yet.", empty: "No matching games", hint: "Try another title or clear the filters to see all games.",
    resource: "Resource details", unavailable: "No listing for this edition", scope: "Launch tests cover startup, the initial interface and input. Flow tests also cover specific actions such as loading a save or changing scenes. Resource links open edition details.",
    source: "Test records", nexas: "NeXAS test records",
  },
};

export function AetherGames() {
  const [language, setLanguage] = useState<Language>("zh");
  const [query, setQuery] = useState("");
  const [engine, setEngine] = useState("");
  const [platform, setPlatform] = useState("");
  const [level, setLevel] = useState<Level | "">("");
  const t = copy[language];
  const zh = language === "zh";

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("lang") === "en") {
      const frame = requestAnimationFrame(() => setLanguage("en"));
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = zh ? "zh-CN" : "en";
    document.title = `${t.heading} — Aether`;
  }, [zh, t.heading]);

  function reset() {
    setQuery("");
    setEngine("");
    setPlatform("");
    setLevel("");
  }

  const groups = filterGames(query, engine, platform, level);
  const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const runtime = engines.find(item => item.name === engine);
  const noRecords = runtime && !gamesByEngine[runtime.name];
  const home = sitePath(zh ? "/" : "/?lang=en");

  return (
    <div className="dl-page catalog-page">
      <a className="skip-link" href="#catalog">{t.skip}</a>
      <div className="dl-sky" aria-hidden="true" />
      <header className="dl-header">
        <a className="dl-brand" href={home}>
          <img src={sitePath("/app-icon.png")} alt="" width="36" height="36" />
          <span>Aether<i> / </i><small>Games</small></span>
        </a>
        <div className="dl-header-actions">
          <a className="dl-home" href={home}><span aria-hidden="true">←</span>{t.home}</a>
          <button className="dl-language" onClick={() => setLanguage(zh ? "en" : "zh")} aria-label={zh ? "Switch to English" : "切换至中文"}>{zh ? "EN" : "中文"}</button>
        </div>
      </header>
      <main className="dl-main" id="catalog">
        <div className="dl-intro catalog-intro">
          <div><h1>{t.heading}</h1><p>{t.summary(games.length, testedEngineCount)}</p></div>
          <div className="catalog-sources">
            <a href={`https://github.com/AetherKiri/Aether/blob/main/doc/verified_games${zh ? ".zh-CN" : ""}.md`}>{t.source} ↗</a>
            <a href="https://github.com/AetherKiri/Aether/pull/709">{t.nexas} ↗</a>
          </div>
        </div>
        <div className="catalog-filters" role="search" aria-label={t.heading}>
          <label className="catalog-search">{t.query}
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t.placeholder} />
          </label>
          <label>{t.engine}
            <select value={engine} onChange={e => setEngine(e.target.value)}>
              <option value="">{t.all}</option>{engines.map(({ name }) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>{t.platform}
            <select value={platform} onChange={e => setPlatform(e.target.value)}>
              <option value="">{t.all}</option>{platforms.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>{t.level}
            <select value={level} onChange={e => setLevel(e.target.value as Level | "")}>
              <option value="">{t.all}</option><option value="flow">{t.flow}</option><option value="smoke">{t.smoke}</option>
            </select>
          </label>
        </div>
        <div className="catalog-status">
          <p role="status">{t.count(total, groups.length)}</p>
          {(query || engine || platform || level) && <button onClick={reset}>{t.reset}</button>}
        </div>
        <p className="catalog-scope">{t.scope}</p>
        {groups.length === 0 && (
          <div className="catalog-empty">
            <h2>{noRecords ? runtime.name : t.empty}</h2>
            <p>{noRecords ? runtime.description[language] : t.hint}</p>
            {noRecords && <p>{t.noRecords}</p>}
          </div>
        )}
        {groups.map(({ name, entries }) => (
          <section key={name} className="catalog-group" aria-label={name}>
            <h2>{name} <small>{entries.length}</small></h2>
            <ul>{entries.map(game => {
              const title = game[language] || game.title;
              return (
                <li key={game.title}>
                  <div className="catalog-title">
                    <h3>{title}</h3>
                    {title !== game.title && <p>{game.title}</p>}
                    {game.edition && <small>{game.edition[language]}</small>}
                  </div>
                  <dl className="catalog-checks">
                    {(["flow", "smoke"] as const).map(check => game.checks[check] && (
                      <div key={check}>
                        <dt data-level={check}>{t[check]}</dt>
                        <dd>{game.checks[check].join(" · ")}</dd>
                      </div>
                    ))}
                  </dl>
                  {game.resource ? (
                    <a className="catalog-resource" href={game.resource} aria-label={`${title} · ${t.resource}`}>
                      {t.resource}<span aria-hidden="true">↗</span>
                    </a>
                  ) : <span className="catalog-unavailable">{t.unavailable}</span>}
                </li>
              );
            })}</ul>
          </section>
        ))}
      </main>
    </div>
  );
}
