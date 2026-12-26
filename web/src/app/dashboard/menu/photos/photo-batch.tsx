"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { matchPhotos } from "@/lib/match-photos";
import { dishPhoto } from "@/lib/shrink-image";
import { setItemPhotosAction } from "../actions";

type Item = { id: string; nameAr: string; nameEn: string | null; hasPhoto: boolean };
type Section = { id: string; name: string; items: Item[] };
type Row = { key: string; file: File; url: string; itemId: string; guess: boolean; problem: string | null };

/** The server takes this many photos in one request (PHOTOS_PER_REQUEST in ../actions). */
const PER_REQUEST = 6;
/** The browser shows a preview of each: more than this at once is heavy for a phone. */
const MAX_FILES = 200;

/** Many photos at once: chosen together, paired with items by name, checked by the owner, then sent in small parts. */
export function PhotoBatch({ sections }: { sections: Section[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const items = new Map(sections.flatMap((s) => s.items.map((i) => [i.id, i] as const)));

  // Previews hold the files in memory until they are let go.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const chosen = rows.filter((row) => row.itemId);
  const times = new Map<string, number>();
  for (const row of chosen) times.set(row.itemId, (times.get(row.itemId) ?? 0) + 1);
  const doubled = [...times].filter(([, n]) => n > 1).map(([id]) => items.get(id)?.nameAr);
  const change = (key: string, patch: Partial<Row>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  function choose(files: File[]) {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    const taken = files.slice(0, MAX_FILES);
    const matches = matchPhotos(
      taken.map((f) => f.name),
      [...items.values()],
    );
    const next = taken.map((file, i) => ({ key: `${i}-${file.name}`, file, url: URL.createObjectURL(file), itemId: matches[i]?.itemId ?? "", guess: matches[i] ? !matches[i].sure : false, problem: null }));
    urls.current = next.map((row) => row.url);
    // What needs a look comes first: no item found, then guesses, then sure ones.
    const order = (row: Row) => (row.itemId === "" ? 0 : row.guess ? 1 : 2);
    setRows(next.sort((a, b) => order(a) - order(b)));
    setMessage(files.length > MAX_FILES ? { text: `أخذنا أول ${MAX_FILES} صورة. ارفعها ثم اختر الباقي.`, ok: false } : null);
  }

  async function upload() {
    setMessage(null);
    setProgress({ done: 0, of: chosen.length });
    const problems = new Map<string, string>();
    let stopped: string | null = null;
    let done = 0;
    for (let at = 0; at < chosen.length && !stopped; at += PER_REQUEST) {
      const part = chosen.slice(at, at + PER_REQUEST);
      const data = new FormData();
      const sent: Row[] = [];
      for (const row of part) {
        try {
          const photo = await dishPhoto(row.file);
          data.append("itemId", row.itemId);
          data.append("photo", photo);
          sent.push(row);
        } catch {
          problems.set(row.key, "تعذّر تجهيز الصورة. جرّب صورة JPEG أو PNG.");
        }
      }
      if (sent.length > 0) {
        try {
          const result = await setItemPhotosAction(data);
          if (result.message) stopped = result.message;
          for (const p of result.problems) problems.set(sent.find((row) => row.itemId === p.itemId)!.key, p.message);
        } catch {
          stopped = "انقطع الاتصال. الصور الباقية في القائمة لم تُرفع، حاول مرة أخرى.";
        }
      }
      if (!stopped) done = Math.min(at + PER_REQUEST, chosen.length);
      setProgress({ done, of: chosen.length });
    }
    const sentKeys = new Set(chosen.slice(0, done).map((row) => row.key));
    // Only what still needs the owner stays in the list.
    setRows((list) => list.filter((row) => !sentKeys.has(row.key) || problems.has(row.key)).map((row) => ({ ...row, problem: problems.get(row.key) ?? null })));
    const saved = [...sentKeys].filter((key) => !problems.has(key)).length;
    setMessage(stopped ? { text: stopped, ok: false } : { text: `حُفظت ${saved} صورة${problems.size > 0 ? `، وبقيت ${problems.size} تحتاج صورة أخرى` : ""}.`, ok: problems.size === 0 });
    setProgress(null);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 rounded-2xl border border-dashed border-zinc-300 bg-white p-4">
        <span className="font-semibold">اختر الصور</span>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic"
          disabled={progress !== null}
          className="text-sm file:me-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-zinc-300 file:bg-white file:px-4 file:font-medium"
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            if (files.length > 0) choose(files);
          }}
        />
      </label>

      {message && (
        <p role="alert" className={`font-medium ${message.ok ? "text-emerald-700" : "text-red-700"}`}>
          {message.text}
        </p>
      )}

      {rows.length > 0 && (
        <>
          <p role="status" className="text-zinc-700">
            {progress ? `جارٍ الرفع: ${progress.done} من ${progress.of}` : `وجدنا صنفاً لـ ${chosen.length} من ${rows.length}. راجع المعلّم منها، واختر صنف الباقي أو اتركه.`}
          </p>
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {rows.map((row) => (
              <li key={row.key} className="flex items-center gap-3 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- a preview of the file on the owner's own device */}
                <img src={row.url} alt="" width={64} height={64} loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-lg bg-zinc-100 object-cover" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-sm text-zinc-600">
                    <bdi>{row.file.name}</bdi>
                  </span>
                  <select
                    value={row.itemId}
                    disabled={progress !== null}
                    aria-label={`صنف الصورة ${row.file.name}`}
                    onChange={(event) => change(row.key, { itemId: event.target.value, guess: false, problem: null })}
                    className="input"
                  >
                    <option value="">لا ترفع هذه الصورة</option>
                    {sections.map((section) => (
                      <optgroup key={section.id} label={section.name}>
                        {section.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.nameAr}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {row.problem ? (
                    <span className="text-sm font-medium text-red-700">{row.problem}</span>
                  ) : (
                    <span className="text-sm text-zinc-700">
                      {row.itemId === "" ? "لم نجد صنفاً بهذا الاسم." : row.guess ? <b className="font-medium text-amber-900">اسم قريب، تأكد منه.</b> : ""}
                      {items.get(row.itemId)?.hasPhoto && " يستبدل الصورة الحالية."}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {doubled.length > 0 && (
            <p role="alert" className="font-medium text-red-700">
              لصنف واحد صورة واحدة. كرّرت: {doubled.join("، ")}.
            </p>
          )}
          <button type="button" onClick={upload} disabled={progress !== null || chosen.length === 0 || doubled.length > 0} className="btn-primary min-h-12 self-start disabled:opacity-50">
            ارفع الصور ({chosen.length})
          </button>
        </>
      )}
    </div>
  );
}
