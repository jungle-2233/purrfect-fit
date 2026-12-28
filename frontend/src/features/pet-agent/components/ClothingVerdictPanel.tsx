import Link from "next/link";
import type { ClothingVerdict } from "../clothingVerdict";

const badgeColor = { fit: "bg-safe", ambiguous: "bg-warn", unfit: "bg-danger", unknown: "bg-foreground-muted" };

export function ClothingVerdictPanel({ view }: { view: ClothingVerdict }) {
  const { badge, title, lines, link, role } = view;
  return (
    <section className="rounded-2xl bg-[#f4e7dd] p-5 text-brand">
      <h3 className="text-lg font-bold">우리 아이 맞춤 판정</h3>
      <div className="mt-2 flex items-start gap-2">
        {badge && <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white ${badgeColor[badge.verdict]}`}>{badge.text}</span>}
        <p role={role} className={badge ? "text-base font-bold" : ""}>{title}</p>
      </div>
      {lines.map(line => <p key={line} className="mt-1.5 text-[13px] text-foreground">{line}</p>)}
      {link && <Link href={link.href} className="mt-2 inline-block text-xs font-bold underline">{link.text} ›</Link>}
    </section>
  );
}
