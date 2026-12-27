import type { ReactNode } from "react";

/** One part of Settings. The id is the anchor other pages link to. */
export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-20 flex-col gap-5"
    >
      <div className="flex flex-col gap-1">
        <h2
          id={`${id}-title`}
          className="font-serif text-2xl font-semibold text-ink"
        >
          {title}
        </h2>
        {description && (
          <p className="text-sm leading-relaxed text-graphite">{description}</p>
        )}
      </div>
      {children}
    </section>
  );
}
