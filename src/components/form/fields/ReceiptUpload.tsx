"use client";

import { useCallback, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";
import type { ReceiptField } from "@/forms/types";
import {
  MAX_RECEIPT_BYTES,
  RECEIPT_ACCEPT,
  isAcceptedReceipt,
  mintReceiptRef,
} from "@/lib/receipt";
import { camp } from "@/config/camp";
import { cn } from "@/lib/cn";
import { CheckIcon } from "@/components/ui/icons";
import { useFieldError } from "../useFieldError";
import { useL } from "../useL";

/**
 * Upload the payment confirmation. Required, and the gate on submitting at all.
 *
 * What is stored in form state is not the file — it is the short reference the
 * endpoint hands back once the document has reached the operators' chat. A
 * `File` object cannot go in there: the draft is `JSON.stringify`d into
 * localStorage every 600 ms and a File serialises to `{}`, so the applicant
 * would come back from a dropped connection to a form that believed it still
 * had their receipt. A string survives that, survives a failed submission, and
 * keeps the submit body a few hundred bytes instead of four megabytes.
 *
 * Images are downscaled before they leave the phone. A modern handset takes an
 * 8 MB photograph of a screen showing 40 characters of transaction detail; at
 * 1600 px on the long edge every one of those characters is still legible and
 * the upload is under half a megabyte, which on Uzbek mobile data is the
 * difference between four seconds and a minute. PDFs and HEICs pass through
 * untouched — a canvas cannot read them, and re-encoding a bank's own PDF would
 * lose the only copy that is machine-checkable.
 *
 * Two rules here were written by an incident on 13 August 2026, when three
 * applicants paid the fee, uploaded a receipt the operators received in full,
 * and never appeared in the sheet at all:
 *
 *   1. The reference is minted on this device, before the request. It used to be
 *      minted by the server and returned in the reply — so the one copy of it
 *      lived inside a response body, and a connection that died in the second
 *      between "Telegram has the document" and "the browser has the JSON" left
 *      the operators holding a bank receipt and the applicant holding a form
 *      that would never unlock.
 *   2. An indeterminate outcome fails open. If we cannot tell whether the upload
 *      landed, the applicant continues and the page says plainly that delivery
 *      is unconfirmed. An operator reconciling one unmatched reference is a
 *      five-minute phone call; a paid applicant stuck one screen before Review
 *      is somebody who is simply lost.
 */

/** Long edge after downscaling. Transaction text stays readable well below this. */
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.8;

type Status =
  "idle" | "compressing" | "uploading" | "done" | "unconfirmed" | "error";
type Failure =
  "tooLarge" | "unsupportedType" | "rateLimited" | "network" | "unconfirmed";

/**
 * References this session could not confirm delivery for.
 *
 * Module-level rather than component state, because the payment step unmounts
 * the moment the applicant walks forward to Review and mounts again when they
 * come back. Local state would be gone by then and they would be looking at a
 * green tick over an upload nobody ever confirmed — which is the specific lie
 * this whole change exists to stop telling.
 *
 * A full page reload does clear it. That is acceptable: the caution here is the
 * applicant's copy of the warning, and the operators' copy is raised by the
 * server, which does not depend on any of this surviving.
 */
const unconfirmedRefs = new Set<string>();

export function ReceiptUpload({ field }: { field: ReceiptField }) {
  const t = useTranslations("form.payment");
  const { t: L } = useL();
  const locale = useLocale();
  const { setValue, getValues } = useFormContext();
  const error = useFieldError(field);

  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [filename, setFilename] = useState("");

  const ref = useWatch({ name: field.id }) as string | undefined;
  const uploaded = typeof ref === "string" && ref.length > 0;
  const unconfirmed =
    uploaded && (status === "unconfirmed" || unconfirmedRefs.has(ref!));

  const upload = useCallback(
    async (file: File) => {
      setFailure(null);
      setFilename(file.name);

      // Every path that ends without a delivered receipt has to empty the file
      // input again. A browser fires `change` only when the value actually
      // changes, so an input still holding the rejected file silently ignores
      // the applicant picking that same screenshot a second time — which is
      // precisely what everybody does after an error. Until this existed the
      // retry button was decorative: it opened the picker, took the file, and
      // fired nothing.
      const reject = (why: Failure) => {
        setStatus("error");
        setFailure(why);
        if (inputRef.current) inputRef.current.value = "";
      };

      if (!isAcceptedReceipt(file.type, file.name)) {
        reject("unsupportedType");
        return;
      }

      let payload: Blob = file;
      let name = file.name;

      if (shouldDownscale(file)) {
        setStatus("compressing");
        const smaller = await downscale(file);
        if (smaller) {
          payload = smaller;
          name = replaceExtension(file.name, "jpg");
        }
      }

      if (payload.size > MAX_RECEIPT_BYTES) {
        reject("tooLarge");
        return;
      }

      setStatus("uploading");

      // Minted here so that it exists on this device before the request leaves
      // it. The server echoes it back rather than inventing its own, which
      // means the reference survives a reply we never get to read.
      const receiptRef = mintReceiptRef();

      const body = new FormData();
      body.append("file", payload, name);
      body.append("receiptRef", receiptRef);
      // Everything the operator needs to attach this payment to a person if the
      // application never arrives. Read at upload time rather than at submit
      // time because that is the only moment we are certain to get.
      body.append("paymentId", asString(getValues("paymentId")));
      body.append("phone", asString(getValues("phone")));
      body.append("fullName", asString(getValues("fullName")));
      body.append("locale", locale);

      try {
        const response = await fetch("/api/receipt", { method: "POST", body });

        // A 4xx is the server saying this particular file will never be
        // accepted, so stop and explain why. Anything else that failed is the
        // server failing at something it might still have done — that falls
        // through to the same treatment as a dropped connection.
        // Registration closed under this tab. Rejecting the file would strand
        // the applicant on the payment step behind an error about their
        // *receipt*, which is not remotely what happened, and would leave them
        // trying smaller JPEGs at midnight. Arm the field instead so Submit
        // becomes reachable: /api/apply answers the same 410 and the form's own
        // closed panel says it in a sentence, with a button that copies their
        // answers out. "unconfirmed" rather than "done" because nothing reached
        // the operators and the label must not claim otherwise.
        if (response.status === 410) {
          setValue(field.id, receiptRef, { shouldValidate: true, shouldDirty: true });
          setStatus("unconfirmed");
          setFailure("unconfirmed");
          if (inputRef.current) inputRef.current.value = "";
          return;
        }

        if (response.status === 429) return reject("rateLimited");
        if (response.status === 413) return reject("tooLarge");
        if (response.status === 415) return reject("unsupportedType");
        if (response.status >= 400 && response.status < 500)
          return reject("network");
        if (!response.ok) throw new Error(`receipt relay ${response.status}`);

        const json = (await response.json()) as { receiptRef?: string };
        setValue(field.id, json.receiptRef || receiptRef, {
          shouldValidate: true,
          shouldDirty: true,
        });
        setStatus("done");
      } catch {
        // We do not know what happened. The request may have reached Telegram
        // and died on the way back, which is the case that stranded three
        // paying applicants; it may equally never have left the handset. Both
        // resolve the same way — carry the reference forward, and say out loud
        // that we could not confirm it. The server reconciles the difference:
        // an application quoting a reference no upload ever armed raises an
        // alert in the operators' chat, and so does an upload that no
        // application ever came back for.
        unconfirmedRefs.add(receiptRef);
        setValue(field.id, receiptRef, {
          shouldValidate: true,
          shouldDirty: true,
        });
        setStatus("unconfirmed");
        setFailure("unconfirmed");
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [field.id, getValues, locale, setValue],
  );

  const clear = useCallback(() => {
    if (ref) unconfirmedRefs.delete(ref);
    setValue(field.id, "", { shouldValidate: true, shouldDirty: true });
    setStatus("idle");
    setFailure(null);
    setFilename("");
    if (inputRef.current) inputRef.current.value = "";
  }, [field.id, ref, setValue]);

  const busy = status === "compressing" || status === "uploading";

  return (
    <div
      id={`field-${field.id}`}
      data-field={field.id}
      className="scroll-mt-32"
    >
      <p className="block text-[0.9375rem] leading-snug font-semibold text-sand-900">
        {L(field.label)}
        <span aria-hidden className="ml-1 text-ember-500">
          *
        </span>
      </p>

      <p
        id={`${field.id}-help`}
        className="mt-1.5 text-[0.8125rem] leading-relaxed text-sand-600"
      >
        {L(field.help) || t("receiptHelp")}
      </p>

      <div
        className={cn(
          "mt-3 rounded-[12px] border-2 border-dashed px-5 py-6 transition-colors duration-150",
          unconfirmed
            ? "border-amber-500/60 bg-amber-100/50"
            : uploaded
              ? "border-jade-500/50 bg-jade-500/[0.05]"
              : error
                ? "border-ember-500 bg-ember-500/[0.04]"
                : "border-sand-300 bg-sand-50",
        )}
      >
        {uploaded ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {unconfirmed ? (
              <span className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold text-amber-700">
                <span aria-hidden className="leading-none">
                  ⚠
                </span>
                {t("receiptUnconfirmed")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold text-jade-500">
                <CheckIcon size={17} />
                {t("receiptDone")}
              </span>
            )}
            <span className="tnum font-mono text-[0.8125rem] font-semibold text-sand-700">
              {ref}
            </span>
            <button
              type="button"
              onClick={clear}
              className="link-underline ml-auto text-[0.8125rem] font-semibold text-ink-600"
            >
              {t("receiptReplace")}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border-2 px-6 py-2.5",
                "text-[0.875rem] font-semibold transition-colors duration-200",
                "border-ink-500 text-ink-700 hover:bg-ink-500/10",
                busy && "cursor-wait opacity-60",
              )}
            >
              {status === "compressing"
                ? t("receiptPreparing")
                : status === "uploading"
                  ? t("receiptUploading")
                  : t("receiptChoose")}
            </button>
            {filename && !busy ? (
              <span className="min-w-0 truncate text-[0.8125rem] text-sand-600">
                {filename}
              </span>
            ) : null}
            <span className="ml-auto text-[0.75rem] font-medium text-sand-600">
              {t("receiptLimit", {
                mb: Math.round(MAX_RECEIPT_BYTES / (1024 * 1024)),
              })}
            </span>
          </div>
        )}

        <input
          ref={inputRef}
          id={field.id}
          type="file"
          accept={RECEIPT_ACCEPT}
          className="sr-only"
          aria-describedby={`${field.id}-help${error ? ` ${field.id}-error` : ""}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </div>

      {unconfirmed ? (
        // Not an error: they can carry on, and the button below is already
        // unlocked. It says so, and it says what makes them safe anyway.
        <p
          role="status"
          className="mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed font-semibold text-amber-700"
        >
          <span aria-hidden className="mt-[0.15em] leading-none">
            ⚠
          </span>
          <span>
            {t("receiptUnconfirmedHelp", { telegram: `@${camp.telegram}` })}
          </span>
        </p>
      ) : failure ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-[0.8125rem] font-semibold text-ember-600"
        >
          <span aria-hidden className="mt-[0.15em] leading-none">
            ⚠
          </span>
          <span>
            {failure === "tooLarge"
              ? t("receiptTooLarge", {
                  mb: Math.round(MAX_RECEIPT_BYTES / (1024 * 1024)),
                })
              : failure === "unsupportedType"
                ? t("receiptUnsupported")
                : failure === "rateLimited"
                  ? t("receiptRateLimited", { telegram: `@${camp.telegram}` })
                  : t("receiptNetwork", { telegram: `@${camp.telegram}` })}
          </span>
        </p>
      ) : error && !uploaded ? (
        <p
          id={`${field.id}-error`}
          className="mt-2 flex items-start gap-1.5 text-[0.8125rem] font-semibold text-ember-600"
        >
          <span aria-hidden className="mt-[0.15em] leading-none">
            ⚠
          </span>
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Only raster formats a canvas can actually decode.
 *
 * HEIC is excluded even though iPhones produce it: Safari will decode it, but no
 * other browser will, and a silent failure here would upload nothing. Passing it
 * through means Telegram receives the original, which its clients render fine.
 */
function shouldDownscale(file: File): boolean {
  return (
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "image/webp"
  );
}

function replaceExtension(name: string, extension: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  return `${base || "receipt"}.${extension}`;
}

/**
 * Returns null on any failure, and the caller uploads the original instead.
 *
 * Every branch here is a way this can legitimately fail — a corrupt image, a
 * canvas the browser refuses to export, an OOM on a low-end phone decoding a
 * 12-megapixel photograph — and none of them is a reason to stop somebody
 * proving they paid. Slow beats blocked.
 */
async function downscale(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    if (scale >= 1) return null;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);

    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", JPEG_QUALITY);
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("decode failed"));
    image.src = url;
  });
}
