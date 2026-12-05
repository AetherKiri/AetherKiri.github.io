"use client";
/* Shared with the Vite entry for GitHub Pages. */

import { sitePath } from "./site-path";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import manifest from "../public/forms/templates.json";
import settings from "./forms-settings.json";
import { fieldLimit, formAction, issueTitleLimit, receiptIdPattern, type FormsManifest, type Receipt } from "./forms-model";
import "./download.css";
import "./forms.css";

type Widget = {
  render: (element: HTMLElement, options: {
    sitekey: string;
    action: string;
    language: string;
    callback: (token: string) => void;
    "expired-callback": () => void;
    "error-callback": () => void;
  }) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};

let widgetScript: Promise<Widget> | undefined;
const formsManifest = manifest as FormsManifest;

function loadWidget() {
  widgetScript ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => {
      const widget = (window as Window & { turnstile?: Widget }).turnstile;
      if (widget) resolve(widget);
      else reject(new Error("Turnstile unavailable"));
    };
    script.onerror = () => {
      widgetScript = undefined;
      script.remove();
      reject(new Error("Turnstile unavailable"));
    };
    document.head.append(script);
  });
  return widgetScript;
}

function templateText(source: string, zh: boolean) {
  const parts = source.split(" / ");
  if (parts.length === 2 && /\p{Script=Han}/u.test(parts[0]) && !/\p{Script=Han}/u.test(parts[1].replace(/“[^”]*”/g, ""))) {
    return zh ? parts[0] : parts[1];
  }
  return source;
}

function HelpText({ text, inline = false }: { text: string; inline?: boolean }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} skipHtml
      allowedElements={inline ? ["p", "strong", "em", "a", "code", "del"] : undefined}
      unwrapDisallowed={inline} components={inline ? { p: "span" } : undefined}>
      {text}
    </Markdown>
  );
}

const errors: Record<string, [string, string]> = {
  invalid: ["请检查标题和各项内容后重试。", "Check the title and form fields and try again."],
  choose_options: ["请为每项必填的多选题至少选择一项。", "Select at least one option in each required multi-select field."],
  attachment_url: ["请为每个附件填写一个能公开访问的 HTTPS 链接。", "Enter one publicly accessible HTTPS link per attachment."],
  too_large: ["提交内容太长，请精简日志后重试。", "The submission is too long. Shorten the logs and try again."],
  template_changed: ["反馈模板已更新。请复制当前填写的内容，刷新页面后重试。", "The form has changed. Copy your draft, reload the page and try again."],
  verification: ["人机验证未通过，请重新验证。", "Verification failed. Complete the challenge again."],
  rate_limit: ["近期提交次数已达上限，请稍后重试。", "The submission limit was reached. Try again later."],
  unavailable: ["提交服务暂时不可用，请稍后重试。", "The submission service is temporarily unavailable. Try again later."],
};

export function AetherForms() {
  const [language, setLanguage] = useState<"zh" | "en">("zh");
  const [selected, setSelected] = useState(formsManifest.templates[0].id);
  const [token, setToken] = useState("");
  const [widgetError, setWidgetError] = useState(false);
  const [widgetRetry, setWidgetRetry] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptId, setReceiptId] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [statusError, setStatusError] = useState(false);
  const widgetHost = useRef<HTMLDivElement>(null);
  const widgetHandle = useRef<{ api: Widget; id: string } | null>(null);
  const requestId = useRef("");
  const [drafts, setDrafts] = useState<Record<string, FormData>>({});
  const zh = language === "zh";
  const template = formsManifest.templates.find(({ id }) => id === selected)!;
  const draftValue = (name: string, defaultValue = "") => String(drafts[selected]?.get(name) ?? defaultValue);
  const configured = Boolean(settings.apiUrl && settings.siteKey);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (new URLSearchParams(location.search).get("lang") === "en") setLanguage("en");
      const id = new URLSearchParams(location.hash.slice(1)).get("receipt") ?? "";
      if (receiptIdPattern.test(id)) setReceiptId(id);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    document.documentElement.lang = zh ? "zh-CN" : "en";
  }, [zh]);

  useEffect(() => {
    if (!configured || receiptId) return;
    let mounted = true;
    loadWidget().then((api) => {
      if (!mounted || !widgetHost.current) return;
      const id = api.render(widgetHost.current, {
        sitekey: settings.siteKey,
        action: formAction,
        language: zh ? "zh-CN" : "en",
        callback: (value) => {
          setToken(value);
          setWidgetError(false);
        },
        "expired-callback": () => setToken(""),
        "error-callback": () => {
          setToken("");
          setWidgetError(true);
        },
      });
      widgetHandle.current = { api, id };
    }).catch(() => { if (mounted) setWidgetError(true); });

    return () => {
      mounted = false;
      const widget = widgetHandle.current;
      if (widget) widget.api.remove(widget.id);
      widgetHandle.current = null;
    };
  }, [configured, receiptId, widgetRetry, zh]);

  useEffect(() => {
    if (!configured || !receiptId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let interval = 3_000;
    async function refresh() {
      try {
        const response = await fetch(settings.apiUrl + "/submissions/" + receiptId, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          setStatusError(true);
          if (response.status === 404) return;
        } else {
          const result: Receipt = await response.json();
          if (controller.signal.aborted) return;
          setReceipt(result);
          setStatusError(false);
          if (result.status !== "pending") return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setStatusError(true);
      }
      if (!controller.signal.aborted) {
        timer = setTimeout(refresh, interval);
        interval = Math.min(interval * 2, 15_000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [configured, receiptId]);

  function clearVerification() {
    setToken("");
    setWidgetError(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const fields: Record<string, FormDataEntryValue | FormDataEntryValue[] | null> = Object.create(null);
    for (const field of template.fields) {
      if (field.type === "markdown") continue;
      const name = "feedback-" + field.id;
      if (field.type === "checkboxes" || field.multiple) {
        const choices = data.getAll(name);
        if (field.required && choices.length === 0) {
          setError("choose_options");
          form.querySelector<HTMLElement>('[name="' + name + '"]')?.focus();
          return;
        }
        fields[field.id] = choices;
      } else {
        fields[field.id] = data.get(name);
      }
    }
    requestId.current ||= crypto.randomUUID();
    setBusy(true);
    setError("");

    try {
      const response = await fetch(settings.apiUrl + "/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          id: requestId.current,
          version: formsManifest.version,
          template: template.id,
          title: data.get("issue-title"),
          fields,
          consent: data.get("public-consent") === "on",
          token,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(Object.hasOwn(errors, result.error) ? result.error : "unavailable");
        return;
      }
      const accepted: Receipt = result;
      history.replaceState(null, "", location.pathname + location.search + "#receipt=" + accepted.id);
      setReceipt(accepted);
      setReceiptId(accepted.id);
    } catch {
      setError("unavailable");
    } finally {
      clearVerification();
      const widget = widgetHandle.current;
      if (widget) widget.api.reset(widget.id);
      setBusy(false);
    }
  }

  function startOver() {
    history.replaceState(null, "", location.pathname + location.search);
    requestId.current = "";
    setDrafts({});
    setReceipt(null);
    setReceiptId("");
    setStatusError(false);
    setError("");
    clearVerification();
  }

  return (
    <div className="dl-page forms-page">
      <a className="skip-link" href="#feedback-content">{zh ? "跳转到反馈表单" : "Skip to feedback"}</a>
      <div className="dl-sky" aria-hidden="true" />
      <header className="dl-header">
        <a className="dl-brand" href={sitePath("/")} aria-label={zh ? "Aether 首页" : "Aether home"}>
          <img src={sitePath("/app-icon.png")} alt="" width="36" height="36" />
          <span>Aether<i> / </i><small>Feedback</small></span>
        </a>
        <div className="dl-header-actions">
          <a className="dl-home" href={sitePath("/")}><span aria-hidden="true">←</span>{zh ? "返回首页" : "Back home"}</a>
          <button className="dl-language" type="button" disabled={busy} onClick={() => {
            clearVerification();
            setLanguage(zh ? "en" : "zh");
          }} aria-label={zh ? "Switch to English" : "切换至中文"}>{zh ? "EN" : "中文"}</button>
        </div>
      </header>

      <main className="dl-main forms-main" id="feedback-content">
        <div className="dl-intro forms-intro">
          <div>
            <h1>{zh ? "反馈与建议" : "Feedback"}</h1>
            <p>{zh ? "报告应用或游戏兼容问题，或分享你希望 Aether 支持的功能。无需 GitHub 账号。" : "Report an app or game compatibility problem, or tell us what you would like Aether to support. No GitHub account required."}</p>
          </div>
        </div>

        {receiptId ? (
          <section className="forms-card" aria-labelledby="receipt-heading">
            <h2 id="receipt-heading">{zh ? "反馈回执" : "Submission receipt"}</h2>
            <div aria-live="polite">
              <p>{statusError ? (zh ? "暂时无法查询此回执。可稍后重新打开本页。" : "This receipt is temporarily unavailable. You can reopen this page later.") :
                receipt?.status === "published" ? (zh ? "已发布到 Aether 的 GitHub 仓库。" : "Published to the Aether GitHub repository.") :
                receipt?.status === "failed" ? (zh ? "发布未得到确认。" : "Publication could not be confirmed.") :
                (zh ? "正在等待发布。可以保存当前页面地址，稍后回来查看。" : "Waiting for publication. Save this page address to check again later.")}</p>
              {receipt?.status === "published" && <a href={"https://github.com/AetherKiri/Aether/issues/" + receipt.issueNumber}>GitHub Issue #{receipt.issueNumber}</a>}
            </div>
            <p className="forms-receipt">{zh ? "回执编号" : "Receipt ID"} <code>{receiptId}</code></p>
            <button className="forms-button" type="button" onClick={startOver}>{zh ? "填写新的反馈" : "Start new feedback"}</button>
          </section>
        ) : (
          <>
            <fieldset className="forms-types" disabled={busy}>
              <legend>{zh ? "反馈类型" : "Feedback type"}</legend>
              {formsManifest.templates.map((choice) => (
                <label key={choice.id}>
                  <input type="radio" name="feedback-type" checked={selected === choice.id} onChange={() => {
                    setSelected(choice.id);
                    setError("");
                  }} />
                  <span><strong>{templateText(choice.name, zh)}</strong><small>{templateText(choice.description, zh)}</small></span>
                </label>
              ))}
            </fieldset>
            <form className="forms-card forms-fields" onSubmit={submit} onChange={(event) => {
              const draft = new FormData(event.currentTarget);
              setDrafts((previous) => ({ ...previous, [selected]: draft }));
            }}>
              <div className="forms-fields" key={selected}>
                <label className="forms-field">
                  <span>{zh ? "标题" : "Title"} <b aria-hidden="true">*</b></span>
                  <span className="forms-title">
                    {template.titlePrefix && <span>{template.titlePrefix.trim()}</span>}
                    <input name="issue-title" required maxLength={issueTitleLimit - template.titlePrefix.length} disabled={busy} defaultValue={draftValue("issue-title", template.titlePrefix ? "" : template.defaultTitle)} />
                  </span>
                </label>

                {template.fields.map((field, index) => {
                  if (field.type === "markdown") return <div key={index} className="forms-help"><HelpText text={field.value} /></div>;
                  const inputId = "feedback-field-" + field.id;
                  const name = "feedback-" + field.id;
                  const description = templateText(field.description, zh);
                  if (field.type === "checkboxes") {
                    const checked = drafts[selected]?.getAll(name) ?? [];
                    return (
                      <fieldset key={field.id} className="forms-field forms-checkboxes" aria-describedby={description ? inputId + "-help" : undefined} disabled={busy}>
                        <legend>{templateText(field.label, zh)} {field.required && <b aria-hidden="true">*</b>}</legend>
                        {description && <div id={inputId + "-help"} className="forms-help"><HelpText text={description} /></div>}
                        <div className="forms-checkbox-options">
                          {field.options?.map((option) => (
                            <label key={option}>
                              <input type="checkbox" name={name} value={option} defaultChecked={checked.includes(option)} required={field.requiredOptions?.includes(option)} />
                              <HelpText text={templateText(option, zh)} inline />
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    );
                  }
                  const attributes = {
                    id: inputId,
                    name,
                    required: field.required,
                    disabled: busy,
                    "aria-describedby": description || field.type === "upload" ? inputId + "-help" : undefined,
                  };
                  return (
                    <div key={field.id} className="forms-field">
                      <label htmlFor={inputId}>{templateText(field.label, zh)} {field.required && <b aria-hidden="true">*</b>}</label>
                      {(description || field.type === "upload") && (
                        <div id={inputId + "-help"} className="forms-help">
                          {description && <HelpText text={description} />}
                          {field.type === "upload" && <p>{zh ? "每行填写一个公开的 HTTPS 附件链接。" : "Enter one public HTTPS attachment link per line."} {field.accept}</p>}
                        </div>
                      )}
                      {field.type === "dropdown" ? (
                        <select {...attributes} multiple={field.multiple} defaultValue={field.multiple
                          ? drafts[selected]?.getAll(name).map(String) ?? (field.defaultValue ? [field.defaultValue] : [])
                          : draftValue(name, field.defaultValue)}>
                          {!field.multiple && <option value="">{zh ? "请选择" : "Select an option"}</option>}
                          {field.options?.map((option) => <option key={option} value={option}>{templateText(option, zh)}</option>)}
                        </select>
                      ) : field.type === "textarea" || field.type === "upload" ? (
                        <textarea {...attributes} className={field.render ? "forms-code-answer" : undefined} placeholder={templateText(field.placeholder, zh)} rows={4} maxLength={fieldLimit} defaultValue={draftValue(name, field.defaultValue)} />
                      ) : (
                        <input {...attributes} placeholder={templateText(field.placeholder, zh)} maxLength={fieldLimit} defaultValue={draftValue(name, field.defaultValue)} />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="forms-submit">
                <p className="forms-help">{zh ? "附件请用可公开访问的链接提供。" : "Share attachments using publicly accessible links."}</p>
                <label className="forms-consent">
                  <input type="checkbox" name="public-consent" required disabled={busy} />
                  <span>{zh ? "我同意将这份反馈公开发布到 GitHub，并已移除个人信息、密钥和私人链接。" : "I agree to publish this feedback publicly on GitHub and have removed personal information, secrets, and private links."}</span>
                </label>
                <div ref={widgetHost} />
                {widgetError && <button type="button" className="forms-retry" onClick={() => {
                  clearVerification();
                  setWidgetRetry((attempt) => attempt + 1);
                }}>{zh ? "重新加载人机验证" : "Reload verification"}</button>}
                {!configured && <p className="forms-help">{zh ? "在线提交暂未开放。" : "Online submission is currently unavailable."}</p>}
                {error && <p className="forms-error" role="alert">{errors[error][zh ? 0 : 1]}</p>}
                <button className="forms-button" type="submit" disabled={!configured || !token || busy}>{busy ? (zh ? "正在提交…" : "Submitting…") : (zh ? "提交反馈" : "Submit feedback")}</button>
              </div>
            </form>
          </>
        )}
        <footer className="forms-footer">
          <a href="https://github.com/AetherKiri/Aether/issues/new/choose">{zh ? "在 GitHub 上提交反馈" : "Submit feedback on GitHub"} ↗</a>
        </footer>
      </main>
    </div>
  );
}
