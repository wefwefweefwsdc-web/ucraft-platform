"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { camp, registrationClosed } from "@/config/camp";
import { cn } from "@/lib/cn";
import { formatApplicationId, normalizeId } from "@/lib/applicationId";
import { loadLastApplication, type LastApplication } from "@/lib/draft";
import { feeDisplay, feeTimingFor, feeUsdFor } from "@/lib/fee";
import { ButtonLink, ExternalButtonLink } from "@/components/ui/Button";
import { IkatDivider } from "@/components/ui/Ikat";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  TelegramIcon,
} from "@/components/ui/icons";

/**
 * The page an applicant reaches at the end of forty-five minutes of work.
 *
 * Everything it knows comes from the client: the `?id=` in the URL and the
 * record the form wrote to localStorage on submit. That makes it a client
 * component, and it means the first paint must not guess — a server-rendered
 * "no application found" that flips to an ID a tick later is worse than a
 * skeleton, because the first thing the applicant reads is that their work
 * vanished.
 */
export function SuccessPanel() {
  const t = useTranslations("payment.success");
  const labels = useTranslations("common.labels");

  const searchParams = useSearchParams();
  const [last, setLast] = useState<LastApplication | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setLast(loadLastApplication());
    setReady(true);
  }, []);

  const paramId = (searchParams.get("id") ?? "").trim();
  const storedId = last?.applicationId ?? "";
  const rawId = paramId || storedId;
  const id = rawId ? formatApplicationId(rawId) : "";

  /**
   * The URL says one thing, the device says another. This is either a stale tab
   * or a hand-edited link, and paying against the wrong ID means the money
   * arrives attached to nobody. Show the caution, withhold the copy button.
   */
  const mismatch = Boolean(
    paramId && storedId && normalizeId(paramId) !== normalizeId(storedId),
  );

  /**
   * The figure differs by category: Self-Funded pays USD 130 — since 6 August
   * 2026, when it stopped being a program fee that fell due after admission —
   * and everyone else 70,000 UZS.
   */
  const amount = feeDisplay(feeUsdFor(last, rawId), labels("uzs"));
  const manual = last?.ingest === "manual";

  /**
   * Whether the money has already moved by the time they read this.
   *
   * Since 18 August 2026 the answer differs by category, at the organising
   * team's instruction: "payment section ni uchiring, application submit
   * qilgandan keyin payment accept qilamiz." A Self-Funded applicant now
   * submits first and pays afterwards, so this page is the only place they are
   * ever told what they owe and what to quote when they pay it. Every other
   * category has paid before the submit button would even enable.
   *
   * `feeTimingFor` is deliberately conservative in both directions — see the
   * ladder in lib/fee.ts. It will not congratulate somebody on a payment they
   * have not made, and it will not bill somebody who holds a receipt.
   */
  const owes = feeTimingFor(last, rawId) === "afterSubmit";

  /**
   * There used to be a 24-hour countdown here, and it is not coming back even
   * now that one category pays afterwards again.
   *
   * A clock is a threat, and the thing it threatens has to be true. We do not
   * void a Self-Funded application at hour twenty-five — the team phones people
   * and chases the fee — so a countdown would be theatre, and theatre aimed at
   * a sixteen-year-old who has just spent forty-five minutes on three essays.
   * The amber panel below says what is owed without inventing a deadline.
   */
  const receiptRef = last?.receiptRef ?? "";

  if (!ready) return <PanelSkeleton />;

  if (!id) {
    return (
      <Card>
        <h1 className="text-h2 font-display">{t("noIdTitle")}</h1>
        <p className="mt-4 leading-relaxed text-sand-700">{t("noIdBody")}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          {/*
            "Start an application" is gone rather than relabelled. This branch
            is for someone who cannot find their ID, and every remaining route
            for them runs through a human — noIdBody already says to message
            @ucraft911 with a name and a phone number. A button here would send
            them to a page that cannot help, and the Telegram button beside it
            is the thing that can.
          */}
          {!registrationClosed && (
            <ButtonLink href="/apply" size="sm">
              {t("noIdCta")}
              <ArrowRightIcon size={16} />
            </ButtonLink>
          )}
          <ExternalButtonLink
            href={camp.telegramUrl}
            variant="secondary"
            size="sm"
          >
            <TelegramIcon size={16} />@{camp.telegram}
          </ExternalButtonLink>
        </div>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-jade-500/12 text-jade-500">
          <CheckIcon size={26} />
        </span>
        <h1 className="text-h1 mt-6 font-display">{t("title")}</h1>
        <p className="text-lead mt-4 font-normal text-sand-700">
          {t(owes ? "leadUnpaid" : "lead")}
        </p>
      </div>

      {mismatch ? (
        <p className="mt-8 rounded-[12px] border-2 border-ember-500/50 bg-ember-400/12 px-5 py-4 text-[0.9375rem] leading-relaxed font-medium text-ember-600">
          {t("mismatchWarning")}
        </p>
      ) : null}

      {manual ? (
        <p className="mt-8 rounded-[12px] border border-ink-200 bg-ink-50 px-5 py-4 text-[0.9375rem] leading-relaxed text-ink-800">
          {t("manualNotice")}
        </p>
      ) : null}

      <IdCard id={id} label={t("idLabel")} copyable={!mismatch} />

      <p className="mt-5 text-center text-[0.9375rem] leading-relaxed font-semibold text-sand-800">
        {t("saveWarning")}
      </p>

      <p className="mt-3 text-center text-[0.875rem] leading-relaxed text-sand-600">
        {t(owes ? "idHelpUnpaid" : "idHelp")}
      </p>

      {owes ? (
        <div className="mt-10 rounded-[16px] border-2 border-amber-500/60 bg-amber-100/50 p-6 sm:p-8">
          <p className="flex items-start gap-2.5 text-[0.9375rem] leading-relaxed font-semibold text-ink-900">
            <span
              aria-hidden
              className="mt-0.5 shrink-0 text-[1.125rem] leading-none text-amber-700"
            >
              ⚠
            </span>
            <span>{t("unpaid", { amount })}</span>
          </p>
          <p className="mt-3.5 border-t border-amber-500/30 pt-3.5 text-[0.875rem] leading-relaxed text-sand-700">
            {t("unpaidHelp")}
          </p>
        </div>
      ) : (
        <div className="mt-10 rounded-[16px] border-2 border-jade-500/40 bg-jade-500/[0.06] p-6 sm:p-8">
          <p className="flex items-start gap-2.5 text-[0.9375rem] leading-relaxed font-semibold text-ink-900">
            <span className="mt-0.5 shrink-0 text-jade-500">
              <CheckIcon size={18} />
            </span>
            <span>{t("paid", { amount })}</span>
          </p>
          {receiptRef ? (
            <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-jade-500/25 pt-4">
              <span className="eyebrow text-sand-600">{t("receiptLabel")}</span>
              <span className="tnum font-mono text-[1.0625rem] font-semibold text-ink-900">
                {receiptRef}
              </span>
            </div>
          ) : null}
        </div>
      )}

      <div className="mt-8 rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-8">
        <h2 className="font-display text-[1.0625rem] font-semibold">
          {t("nextTitle")}
        </h2>
        <ol className="mt-4 space-y-3.5">
          {(t.raw(owes ? "nextStepsUnpaid" : "nextSteps") as string[]).map(
            (step, index) => (
              <li key={step} className="flex gap-3.5">
                <span className="tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-950 text-[0.75rem] font-bold text-orchid-200">
                  {index + 1}
                </span>
                <span className="text-[0.9375rem] leading-relaxed text-sand-700">
                  {step}
                </span>
              </li>
            ),
          )}
        </ol>
      </div>

      {/* One primary action, and which one depends on whether they still owe. */}
      <div className="mt-9 flex flex-wrap justify-center gap-3">
        {owes ? (
          <>
            <ButtonLink href="/payment">
              {t("ctaPay")}
              <ArrowRightIcon size={16} />
            </ButtonLink>
            <ButtonLink href="/" variant="secondary">
              {t("ctaHome")}
            </ButtonLink>
          </>
        ) : (
          <ButtonLink href="/">
            {t("ctaHome")}
            <ArrowRightIcon size={16} />
          </ButtonLink>
        )}
      </div>

      <IkatDivider className="mt-14 text-orchid-400" />

      <p className="mt-8 text-center text-[0.875rem] text-sand-600">
        <a
          href={camp.telegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline inline-flex items-center gap-1.5 font-semibold text-ink-600"
        >
          <TelegramIcon size={15} />@{camp.telegram}
        </a>
      </p>
    </div>
  );
}

/* ── The ticket ─────────────────────────────────────────────────────────────── */

function IdCard({
  id,
  label,
  copyable,
}: {
  id: string;
  label: string;
  copyable: boolean;
}) {
  const t = useTranslations("payment.success");
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      // In-app browsers and insecure contexts refuse the clipboard. The ID is
      // selectable on screen, so this degrades quietly — but the button must
      // never claim a copy that did not happen.
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 3000);
  }, [id]);

  return (
    <div className="register-night mt-10 overflow-hidden rounded-[18px] border border-orchid-200/30 shadow-[0_2px_8px_rgba(28,24,18,.1),0_24px_60px_-28px_rgba(23,14,31,.55)]">
      <div className="px-6 py-9 text-center sm:px-10">
        <p className="eyebrow text-orchid-200/75">{label}</p>
        <p className="tnum mt-4 font-mono text-[clamp(1.75rem,7vw,2.75rem)] font-semibold break-all text-orchid-200 [letter-spacing:0.04em]">
          {id}
        </p>

        {copyable ? (
          <button
            type="button"
            onClick={copy}
            className={cn(
              "mt-6 inline-flex items-center gap-2 rounded-full border px-5 py-2.5",
              "text-[0.8125rem] font-semibold transition-colors duration-200",
              copied
                ? "border-jade-300/60 bg-jade-300/12 text-jade-300"
                : "border-orchid-200/45 text-orchid-100 hover:bg-orchid-200/12 hover:border-orchid-200/80",
            )}
          >
            {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
            {copied ? t("idCopied") : t("idCopy")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* ── Pre-hydration shell ────────────────────────────────────────────────────── */

function PanelSkeleton() {
  return (
    <div className="mx-auto max-w-2xl" aria-hidden>
      <div className="mx-auto h-14 w-14 animate-pulse rounded-full bg-sand-200" />
      <div className="mx-auto mt-6 h-9 w-3/4 animate-pulse rounded bg-sand-200" />
      <div className="mx-auto mt-4 h-5 w-5/6 animate-pulse rounded bg-sand-100" />
      <div className="mt-10 h-40 animate-pulse rounded-[18px] bg-sand-200" />
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl rounded-[16px] border border-sand-200 bg-sand-0 p-6 shadow-[var(--shadow-card)] sm:p-9">
      {children}
    </div>
  );
}
