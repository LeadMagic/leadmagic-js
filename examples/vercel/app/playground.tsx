"use client";

import type { ChangeEvent, FormEvent, MouseEvent } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Product } from "../lib/products";
import { isProduct, products } from "../lib/products";

const groups: { label: string; entries: Product[] }[] = [
  { label: "People", entries: ["email_validation", "email_finder"] },
  { label: "Companies", entries: ["company_finder", "company_funding"] },
];

const marks = {
  email_validation: "@",
  email_finder: "⌕",
  company_finder: "▦",
  company_funding: "▥",
} as const;
const labels: Record<string, string> = {
  email: "Email address",
  fullName: "Full name",
  domain: "Company domain",
};

interface Reply {
  body: string;
  status: number;
}

function jobUrl(jobId: string) {
  return `/api/sandbox?jobId=${encodeURIComponent(jobId)}`;
}

function Output({
  example,
  pending,
  reply,
}: {
  example: string;
  pending: string;
  reply?: Reply;
}) {
  let title = "SDK example";
  let label: string | number = "TYPESCRIPT";
  let content = example;
  if (pending) {
    title = "Response";
    label = "PENDING";
    content = "Waiting for LeadMagic…";
  } else if (reply) {
    title = "Response";
    label = reply.status || "OFFLINE";
    content = reply.body;
  }
  return (
    <section
      aria-busy={Boolean(pending)}
      aria-live="polite"
      className="output-panel"
    >
      <div className="output-title">
        <h2>{title}</h2>
        <span>{label}</span>
      </div>
      <pre>
        <code>{content}</code>
      </pre>
    </section>
  );
}

function Stage({ product }: { product: Product }) {
  const config = products[product];
  const [bulk, setBulk] = useState(false);
  const [jobId, setJobId] = useState("");
  const [reply, setReply] = useState<Reply>();
  const [downloadableJob, setDownloadableJob] = useState("");
  const [pending, setPending] = useState("");
  const storage = `leadmagic-playground-${product}`;
  useEffect(() => {
    try {
      setJobId(localStorage.getItem(storage) ?? "");
    } catch {
      /* Storage is optional. */
    }
  }, [storage]);

  const changeMode = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    setBulk(event.currentTarget.value === "bulk");
    setReply(undefined);
  }, []);

  const call = useCallback(
    async (action: string, body?: unknown) => {
      setPending(action);
      setReply(undefined);
      try {
        const response = body
          ? await fetch("/api/sandbox", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            })
          : await fetch(jobUrl(jobId));
        const data = await response.json();
        if (action === "status") {
          setDownloadableJob(
            response.ok && data.data?.status === "completed" ? jobId : ""
          );
        }
        setReply({
          body: JSON.stringify(data, null, 2),
          status: response.status,
        });
        if (
          action === "submit" &&
          response.ok &&
          typeof data.data?.jobId === "string"
        ) {
          setJobId(data.data.jobId);
          try {
            localStorage.setItem(storage, data.data.jobId);
          } catch {
            /* Keep the ID available in this session. */
          }
        }
      } catch {
        setReply({
          body: "Could not reach the sandbox. Try again after checking your connection.",
          status: 0,
        });
      } finally {
        setPending("");
      }
    },
    [jobId, storage]
  );

  const onSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (!bulk) {
        const input = Object.fromEntries(
          Object.keys(config.sample).map((key) => [key, form.get(key)])
        );
        await call("lookup", { action: "lookup", product, input });
        return;
      }
      let rows: unknown;
      try {
        rows = JSON.parse(String(form.get("rows")));
      } catch {
        setReply({ body: "Enter the rows as a JSON array.", status: 400 });
        return;
      }
      const trigger = (event.nativeEvent as SubmitEvent).submitter;
      const action =
        trigger instanceof HTMLButtonElement && trigger.value === "preview"
          ? "preview"
          : "submit";
      await call(action, { action, product, rows });
    },
    [bulk, call, product, config.sample]
  );

  const refreshStatus = useCallback(() => call("status"), [call]);
  const changeJob = useCallback(
    (event: ChangeEvent<HTMLInputElement>) =>
      setJobId(event.target.value.trim()),
    []
  );
  const input = config.sample;
  const example = bulk
    ? `import { createBulkClient } from "@leadmagic/sdk/bulk";\n\nconst bulk = createBulkClient({ sandbox: true });\nconst job = await bulk.submit({\n  product: "${product}",\n  rows: ${JSON.stringify(config.rows.slice(0, 1))},\n});`
    : `import { createClient } from "@leadmagic/sdk";\n\nconst lm = createClient({ sandbox: true });\nconst result = await lm.${config.method}(\n  ${"email" in input ? JSON.stringify(input.email) : JSON.stringify(input)},\n);`;

  let actionLabel = bulk ? "Submit job" : "Run lookup";
  if (["lookup", "submit"].includes(pending)) {
    actionLabel = "Sending…";
  }
  return (
    <div className="stage">
      <div className="breadcrumb">
        Playground <span>/</span>{" "}
        {product.startsWith("email") ? "People" : "Companies"}
      </div>
      <h1>{config.title}</h1>
      <p className="intro">{config.description}</p>
      <div className="tabs">
        <button
          aria-pressed={!bulk}
          disabled={Boolean(pending)}
          onClick={changeMode}
          type="button"
          value="single"
        >
          Single lookup
        </button>
        <button
          aria-pressed={bulk}
          disabled={Boolean(pending)}
          onClick={changeMode}
          type="button"
          value="bulk"
        >
          Bulk queue
        </button>
      </div>
      <div className="cards">
        <section className="request-panel">
          <h2>Request</h2>
          <div className="endpoint">
            <b>POST</b>
            <code>{bulk ? "/bulk/submit" : config.path}</code>
          </div>
          <form key={bulk ? "bulk" : "single"} onSubmit={onSubmit}>
            {bulk ? (
              <label>
                Input rows <small>JSON · 1–10 rows</small>
                <textarea
                  defaultValue={JSON.stringify(config.rows, null, 2)}
                  name="rows"
                  required
                  rows={9}
                  spellCheck={false}
                />
              </label>
            ) : (
              Object.entries(input).map(([name, value]) => (
                <label key={name}>
                  {labels[name]}
                  <input
                    defaultValue={value}
                    maxLength={512}
                    name={name}
                    required
                    type={name === "email" ? "email" : "text"}
                  />
                </label>
              ))
            )}
            <div className="actions">
              <button
                className="primary"
                disabled={Boolean(pending)}
                type="submit"
                value={bulk ? "submit" : "lookup"}
              >
                {actionLabel} <span aria-hidden="true">↗</span>
              </button>
              {bulk === true && (
                <button
                  className="secondary"
                  disabled={Boolean(pending)}
                  type="submit"
                  value="preview"
                >
                  {pending === "preview" ? "Checking…" : "Preview rows"}
                </button>
              )}
            </div>
          </form>
          {bulk === true && (
            <div className="resume">
              <h2>Resume a job</h2>
              <label htmlFor="job-id">Job ID</label>
              <input
                id="job-id"
                maxLength={180}
                onChange={changeJob}
                placeholder="Paste a sandbox job ID"
                value={jobId}
              />
              <div className="actions">
                <button
                  className="secondary"
                  disabled={!jobId || Boolean(pending)}
                  onClick={refreshStatus}
                  type="button"
                >
                  {pending === "status" ? "Checking…" : "Check status"}
                </button>
                {jobId.length > 0 && jobId === downloadableJob && (
                  <a
                    className="download"
                    download
                    href={`${jobUrl(jobId)}&format=csv`}
                  >
                    Download CSV ↓
                  </a>
                )}
              </div>
            </div>
          )}
        </section>
        <Output example={example} pending={pending} reply={reply} />
      </div>
      <div className="footnote">
        <span className="dot" /> Synthetic data · No API key or credits required
      </div>
    </div>
  );
}

export function Playground() {
  const [product, setProduct] = useState<Product>("email_validation");
  const select = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    if (isProduct(event.currentTarget.value)) {
      setProduct(event.currentTarget.value);
    }
  }, []);
  return (
    <div className="app-shell">
      <aside>
        <div className="brand">
          <span aria-hidden="true" className="brand-mark">
            L
          </span>
          LeadMagic
        </div>
        <nav aria-label="Products">
          <h2>API Playground</h2>
          {groups.map((group) => (
            <div className="group" key={group.label}>
              <p>{group.label}</p>
              {group.entries.map((item) => (
                <button
                  aria-pressed={product === item}
                  key={item}
                  onClick={select}
                  type="button"
                  value={item}
                >
                  <span aria-hidden="true">{marks[item]}</span>
                  {products[item].title}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <a className="docs" href="https://leadmagic.io/docs/sdk/introduction">
          SDK documentation <span aria-hidden="true">↗</span>
        </a>
      </aside>
      <main>
        <header>
          <span>Developer workspace</span>
          <span className="environment">
            <i /> Sandbox
          </span>
        </header>
        <Stage key={product} product={product} />
      </main>
    </div>
  );
}
