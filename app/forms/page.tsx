import type { Metadata } from "next";
import { AetherForms } from "../forms-page";

export const metadata: Metadata = {
  title: "反馈与建议 — Aether",
  description: "提交 Aether 的 Bug 反馈或功能建议。",
  alternates: { canonical: "/forms/" },
};

export default function FormsPage() {
  return <AetherForms />;
}
