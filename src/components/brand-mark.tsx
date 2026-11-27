import Image from "next/image";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block shrink-0 overflow-hidden rounded-xl border border-ink-100 bg-surface ${className}`}
    >
      <Image
        alt=""
        className="h-full w-full object-cover"
        height={310}
        src="/oddsintel-mark.png"
        width={310}
      />
    </span>
  );
}
