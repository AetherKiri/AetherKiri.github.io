import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Aether organization website", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Aether/);
  assert.match(html, /Godot/);
  assert.match(html, /KiriKiri2/);
  for (const runtime of ["Ren’Py 8", "Siglus", "AliceSoft System 4", "YU-RIS", "BGI / Ethornell", "ADV Player HD", "Escu:de / ACPX", "SystemC", "EntisGLS / Cotopha", "TyranoScript", "Flash"]) {
    assert.ok(html.includes(runtime), `Missing runtime ${runtime}`);
  }
  assert.match(html, /30 种运行时与播放器/);
  assert.match(html, /href="\/games\/"/);
  assert.match(html, /咖啡权益/);
  assert.match(html, /实验性/);
  const release = JSON.parse(await readFile(new URL("../app/download-release.json", import.meta.url)));
  assert.ok(html.includes(`Aether ${release.tag} 稳定版已发布`));
  assert.match(html, /下载 Aether/);
  assert.match(html, /GitHub Issues/);
  assert.match(html, /href="\/forms\/"/);
  assert.match(html, /GitHub/);
  assert.doesNotMatch(html, /八大|8 runtimes|0\.1\.0-alpha\.3|LATEST UPDATE|codex-preview|Your site is taking shape/);
});

test("renders every verified edition and its resource availability at /games", async () => {
  const catalog = JSON.parse(await readFile(new URL("../app/games-catalog.json", import.meta.url)));
  const response = await render("/games");
  assert.equal(response.status, 200);
  const html = await response.text();
  const entries = Object.values(catalog).flat();
  assert.match(html, /支持的引擎与游戏/);
  assert.match(html, new RegExp(`收录 ${entries.length} 款`));
  assert.equal((html.match(/class="catalog-resource"/g) ?? []).length, entries.filter(game => game.resource).length);
  for (const game of entries) {
    assert.ok(Object.values(game.checks).flat().length, game.title);
    if (!game.resource) {
      assert.ok(html.includes("暂无对应版本资源页"));
      continue;
    }
    assert.match(game.resource, /^https:\/\//);
    assert.doesNotMatch(game.resource, /\.(zip|rar|7z|exe|apk|torrent)(?:[?#]|$)/i);
    assert.ok(html.includes(`href="${game.resource}"`), game.title);
  }
});

test("server-renders the dedicated stable download page", async () => {
  const response = await render("/download");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /最新稳定版/);
  assert.match(html, /选择你的平台/);
  assert.match(html, /github\.com\/AetherKiri\/Aether\/releases\/download\//);
  assert.doesNotMatch(html, /全部版本|搜索版本|最新预览版|version-options/);
});

test("server-renders the feedback route using the synchronized bug template", async () => {
  const response = await render("/forms");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /反馈与建议/);
  assert.match(html, /Bug 反馈/);
  assert.match(html, /功能建议/);
  for (const language of ["简体中文", "English"]) {
    assert.ok(html.includes(language), `Missing language option ${language}`);
  }
  assert.doesNotMatch(html, /<option[^>]*value="(?:ja|ko|es)"/);
  assert.match(html, /template=bug-report-zh\.yml/);
  assert.match(html, /<input[^>]*type="checkbox"[^>]*name="feedback-platform"/);
  assert.match(html, /name="public-consent"/);
});

test("contains static hosting and social preview assets", async () => {
  const [pagesHtml, packageJson] = await Promise.all([
    readFile(new URL("../github-pages/index.html", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    access(new URL("../public/app-icon.png", import.meta.url)),
    access(new URL("../public/hero-background-v2.webp", import.meta.url)),
    access(new URL("../public/hero-character-v2.webp", import.meta.url)),
    access(new URL("../public/hero-orrery-v2.webp", import.meta.url)),
    access(new URL("../public/og-aether.png", import.meta.url)),
  ]);

  assert.match(pagesHtml, /https:\/\/aetherkiri\.github\.io\//);
  assert.match(pagesHtml, /og-aether\.png/);
  assert.match(packageJson, /"build:pages"/);
});
