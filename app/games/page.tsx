import type { Metadata } from "next";
import { AetherGames } from "../games-page";

export const metadata: Metadata = {
  title: "支持的引擎与游戏 — Aether",
  description: "按游戏名、引擎和验证平台查找兼容游戏及对应版本的资源详情页。",
  alternates: { canonical: "/games/" },
  openGraph: { title: "支持的引擎与游戏 — Aether", url: "/games/", images: ["/og-aether.png"] },
};

export default function GamesPage() {
  return <AetherGames />;
}
