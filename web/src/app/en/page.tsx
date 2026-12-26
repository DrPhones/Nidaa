import type { Metadata } from "next";
import Link from "next/link";
import { contact, whatsappUrl } from "../_marketing/content";

const description = "A digital menu, ordering from the table, the car or the counter, and an alert on the customer's own phone when the order is ready. For restaurants, cafes and any shop that prepares orders.";
export const metadata: Metadata = { title: "Menu, phone ordering and order-ready alerts", description, alternates: { languages: { ar: "/", en: "/en" } } };

// As on the Arabic page: only what the app does today.
const POINTS = [
  ["Ordering from the phone", "From the table, the car, or for pickup. You accept the order or decline it with a reason, and the customer pays you as usual."],
  ["An alert when it is ready", "The customer follows the order on their phone. If they turned alerts on, the phone rings when you press Ready."],
  ["A code for every table", "Customers order from their table, call a waiter or ask for the bill."],
  ["Screens for the kitchen and the hall", "Any tablet or TV with a browser. Late orders change colour, and the kitchen screen speaks English too."],
  ["Stamps or points", "A loyalty card with no app, no phone number and no name."],
  ["Reports for every branch", "Sales, best sellers, preparation time and ratings for any period."],
] as const;

export default function EnglishPage() {
  return (
    <div lang="en" dir="ltr" className="flex flex-1 flex-col text-start">
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-14 px-4 py-8 sm:px-6">
        <Link href="/" lang="ar" className="btn-link inline-flex min-h-11 items-center self-end">العربية</Link>
        <header className="flex flex-col items-start gap-6">
          <h1 className="text-4xl leading-tight font-bold text-balance sm:text-6xl">Your customers know their order is ready</h1>
          <p className="max-w-prose text-lg text-pretty text-zinc-700 sm:text-xl">{description} No app and no pagers.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/demo" className="btn-primary inline-flex min-h-12 items-center px-7 text-lg">Try a full demo shop</Link>
            <Link href="/login" className="btn-secondary inline-flex min-h-12 items-center px-7 text-lg">Set up your shop</Link>
          </div>
        </header>
        <dl className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {POINTS.map(([title, text]) => (
            <div key={title} className="flex flex-col gap-1"><dt className="text-xl font-bold">{title}</dt><dd className="text-pretty text-zinc-700">{text}</dd></div>
          ))}
        </dl>
        <p className="text-zinc-700">
          The dashboard is in Arabic. Questions? <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn-link text-base">WhatsApp</a> or <a href={`mailto:${contact.email}`} className="btn-link text-base">{contact.email}</a>.
        </p>
      </main>
    </div>
  );
}
