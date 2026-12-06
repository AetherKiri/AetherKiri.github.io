"use client";
/* Shared with the Vite entry for GitHub Pages. */

import { sitePath } from "./site-path";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import manifest from "../public/forms/templates.json";
import settings from "./forms-settings.json";
import locales from "./forms-locales.json";
import { formsCopy, type FormsError, type FormsLocale } from "./forms-copy";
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

function HelpText({ text, inline = false }: { text: string; inline?: boolean }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} skipHtml
      allowedElements={inline ? ["p", "strong", "em", "a", "code", "del"] : undefined}
      unwrapDisallowed={inline} components={inline ? { p: "span" } : undefined}>
      {text}
    </Markdown>
  );
}

function supportedLocale(value: string) {
  const code = value.toLowerCase().split(/[-_]/, 1)[0];
  return Object.hasOwn(formsCopy, code) ? code as FormsLocale : undefined;
}

export function AetherForms() {
  const [language, setLanguage] = useState<FormsLocale>("zh");
  const [selected, setSelected] = useState<"bug" | "feature">("bug");
  const [token, setToken] = useState("");
  const [widgetError, setWidgetError] = useState(false);
  const [widgetRetry, setWidgetRetry] = useState(0);
  const [error, setError] = useState<FormsError | "">("");
  const [busy, setBusy] = useState(false);
  const [receiptId, setReceiptId] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [statusError, setStatusError] = useState(false);
  const widgetHost = useRef<HTMLDivElement>(null);
  const widgetHandle = useRef<{ api: Widget; id: string } | null>(null);
  const requestId = useRef("");
  const [drafts, setDrafts] = useState<Record<string, FormData>>({});
  const locale = locales.find(({ code }) => code === language)!;
  const t = formsCopy[language];
  const choices = (["bug", "feature"] as const).map((kind) => ({
    kind,
    template: formsManifest.templates.find(({ id }) => id === kind + "-" + language)!,
  }));
  const template = choices.find(({ kind }) => kind === selected)!.template;
  const draft = drafts[template.id];
  const draftValue = (name: string, defaultValue = "") => String(draft?.get(name) ?? defaultValue);
  const configured = Boolean(settings.apiUrl && settings.siteKey);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const explicitLanguage = new URLSearchParams(location.search).get("lang");
      const preferred = explicitLanguage
        ? supportedLocale(explicitLanguage)
        : navigator.languages.map(supportedLocale).find(Boolean);
      setLanguage(preferred ?? "en");
      const id = new URLSearchParams(location.hash.slice(1)).get("receipt") ?? "";
      if (receiptIdPattern.test(id)) setReceiptId(id);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale.language;
    document.title = t.heading + " — Aether";
  }, [locale.language, t.heading]);

  useEffect(() => {
    if (!configured || receiptId) return;
    let mounted = true;
    loadWidget().then((api) => {
      if (!mounted || !widgetHost.current) return;
      const id = api.render(widgetHost.current, {
        sitekey: settings.siteKey,
        action: formAction,
        language: locale.language,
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
  }, [configured, receiptId, widgetRetry, locale.language]);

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
        setError(Object.hasOwn(t.errors, result.error) ? result.error : "unavailable");
        return;
      }
      const accepted: Receipt = result;
      const receiptUrl = new URL(location.href);
      receiptUrl.searchParams.set("lang", language);
      receiptUrl.hash = "receipt=" + accepted.id;
      history.replaceState(null, "", receiptUrl);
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
      <a className="skip-link" href="#feedback-content">{t.skip}</a>
      <div className="dl-sky" aria-hidden="true" />
      <header className="dl-header">
        <a className="dl-brand" href={sitePath("/")} aria-label={t.home}>
          <img src={sitePath("/app-icon.png")} alt="" width="36" height="36" />
          <span>Aether</span>
        </a>
        <div className="dl-header-actions">
          <a className="dl-home" href={sitePath("/")}><span aria-hidden="true">←</span>{t.back}</a>
          <select className="dl-language forms-language" aria-label={t.language} value={language} disabled={busy} onChange={(event) => {
            const next = event.currentTarget.value as FormsLocale;
            const url = new URL(location.href);
            url.searchParams.set("lang", next);
            history.replaceState(null, "", url);
            clearVerification();
            setLanguage(next);
          }}>
            {locales.map((choice) => <option key={choice.code} value={choice.code} lang={choice.language}>{choice.label}</option>)}
          </select>
        </div>
      </header>

      <main className="dl-main forms-main" id="feedback-content">
        <div className="dl-intro forms-intro">
          <div>
            <h1>{t.heading}</h1>
            <p>{t.intro}</p>
          </div>
        </div>

        {receiptId ? (
          <section className="forms-card" aria-labelledby="receipt-heading">
            <h2 id="receipt-heading">{t.receipt}</h2>
            <div aria-live="polite">
              <p>{statusError ? t.receiptUnavailable :
                receipt?.status === "published" ? t.published :
                receipt?.status === "failed" ? t.failed :
                t.pending}</p>
              {receipt?.status === "published" && <a href={"https://github.com/AetherKiri/Aether/issues/" + receipt.issueNumber}>GitHub Issue #{receipt.issueNumber}</a>}
            </div>
            <p className="forms-receipt">{t.receiptId} <code>{receiptId}</code></p>
            <button className="forms-button" type="button" onClick={startOver}>{t.startOver}</button>
          </section>
        ) : (
          <>
            <fieldset className="forms-types" disabled={busy}>
              <legend>{t.type}</legend>
              {choices.map(({ kind, template: choice }) => (
                <label key={choice.id}>
                  <input type="radio" name="feedback-type" checked={selected === kind} onChange={() => {
                    setSelected(kind);
                    setError("");
                  }} />
                  <span><strong>{choice.name}</strong><small>{choice.description}</small></span>
                </label>
              ))}
            </fieldset>
            <form className="forms-card forms-fields" onSubmit={submit} onChange={(event) => {
              const values = new FormData(event.currentTarget);
              setDrafts((previous) => ({ ...previous, [template.id]: values }));
            }}>
              <div className="forms-fields" key={template.id}>
                <label className="forms-field">
                  <span>{t.title} <b aria-hidden="true">*</b></span>
                  <span className="forms-title">
                    {template.titlePrefix && <span>{template.titlePrefix.trim()}</span>}
                    <input name="issue-title" required maxLength={issueTitleLimit - template.titlePrefix.length} disabled={busy} defaultValue={draftValue("issue-title", template.titlePrefix ? "" : template.defaultTitle)} />
                  </span>
                </label>

                {template.fields.map((field, index) => {
                  if (field.type === "markdown") return <div key={index} className="forms-help"><HelpText text={field.value} /></div>;
                  const inputId = "feedback-field-" + field.id;
                  const name = "feedback-" + field.id;
                  const description = field.description;
                  if (field.type === "checkboxes") {
                    const checked = draft?.getAll(name) ?? [];
                    return (
                      <fieldset key={field.id} className="forms-field forms-checkboxes" aria-describedby={description ? inputId + "-help" : undefined} disabled={busy}>
                        <legend>{field.label} {field.required && <b aria-hidden="true">*</b>}</legend>
                        {description && <div id={inputId + "-help"} className="forms-help"><HelpText text={description} /></div>}
                        <div className="forms-checkbox-options">
                          {field.options?.map((option) => (
                            <label key={option}>
                              <input type="checkbox" name={name} value={option} defaultChecked={checked.includes(option)} required={field.requiredOptions?.includes(option)} />
                              <HelpText text={option} inline />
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
                      <label htmlFor={inputId}>{field.label} {field.required && <b aria-hidden="true">*</b>}</label>
                      {(description || field.type === "upload") && (
                        <div id={inputId + "-help"} className="forms-help">
                          {description && <HelpText text={description} />}
                          {field.type === "upload" && <p>{t.attachmentInput} {field.accept}</p>}
                        </div>
                      )}
                      {field.type === "dropdown" ? (
                        <select {...attributes} multiple={field.multiple} defaultValue={field.multiple
                          ? draft?.getAll(name).map(String) ?? (field.defaultValue ? [field.defaultValue] : [])
                          : draftValue(name, field.defaultValue)}>
                          {!field.multiple && <option value="">{t.select}</option>}
                          {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      ) : field.type === "textarea" || field.type === "upload" ? (
                        <textarea {...attributes} className={field.render ? "forms-code-answer" : undefined} placeholder={field.placeholder} rows={4} maxLength={fieldLimit} defaultValue={draftValue(name, field.defaultValue)} />
                      ) : (
                        <input {...attributes} placeholder={field.placeholder} maxLength={fieldLimit} defaultValue={draftValue(name, field.defaultValue)} />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="forms-submit">
                <p className="forms-help">{t.attachments}</p>
                <label className="forms-consent">
                  <input type="checkbox" name="public-consent" required disabled={busy} />
                  <span>{t.consent}</span>
                </label>
                <div ref={widgetHost} />
                {widgetError && <button type="button" className="forms-retry" onClick={() => {
                  clearVerification();
                  setWidgetRetry((attempt) => attempt + 1);
                }}>{t.reloadVerification}</button>}
                {!configured && <p className="forms-help">{t.closed}</p>}
                {error && <p className="forms-error" role="alert">{t.errors[error]}</p>}
                <button className="forms-button" type="submit" disabled={!configured || !token || busy}>{busy ? t.submitting : t.submit}</button>
              </div>
            </form>
          </>
        )}
        <footer className="forms-footer">
          <a href={"https://github.com/AetherKiri/Aether/issues/new?template=" + locale[selected]}>{t.github} ↗</a>
        </footer>
      </main>
    </div>
  );
}
