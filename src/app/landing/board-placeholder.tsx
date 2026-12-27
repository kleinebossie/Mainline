import { cn } from "@/lib/utils";

/** An empty board, so the page does not move when the real one arrives. */
export function BoardPlaceholder({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("aspect-square w-full rounded-md", className)}
      style={{
        background:
          "repeating-conic-gradient(var(--board-dark) 0 25%, var(--board-light) 0 50%) 0 0 / 25% 25%",
      }}
    />
  );
}
