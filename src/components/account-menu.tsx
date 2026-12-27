"use client";

import Link from "next/link";
import {
  CircleUserRound,
  Info,
  Laptop,
  LogIn,
  LogOut,
  MessageSquare,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { useTheme } from "next-themes";

import { PendingSubmitButton } from "@/components/pending-submit-button";
import { buttonVariants } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { useViewer } from "@/components/viewer";
import { signOutAction } from "@/server/auth-actions";

const LINKS = [
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/settings#feedback", label: "Feedback", icon: MessageSquare },
  { href: "/about", label: "About", icon: Info },
] as const;

const THEMES = [
  { id: "system", label: "Same as device", icon: Laptop },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
] as const;

export function AccountMenu() {
  const { setTheme } = useTheme();
  const { isGuest } = useViewer();

  return (
    <div className="flex items-center gap-1">
      {isGuest && (
        <Link
          href="/signin"
          className={buttonVariants({ variant: "quiet", size: "sm" })}
        >
          Sign in
        </Link>
      )}
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            className="flex h-11 w-11 items-center justify-center rounded-sm text-graphite transition-colors hover:bg-ink/[0.04] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-ink/[0.06] data-[state=open]:text-ink"
          >
            <CircleUserRound className="h-5 w-5" aria-hidden />
          </button>
        </MenuTrigger>
        <MenuContent align="end" className="w-52">
          {LINKS.map(({ href, label, icon: Icon }) => (
            <MenuItem key={href} asChild>
              <Link href={href} className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 text-graphite" aria-hidden />
                {label}
              </Link>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>Theme</MenuLabel>
          {THEMES.map(({ id, label, icon: Icon }) => (
            <MenuItem
              key={id}
              onSelect={() => setTheme(id)}
              className="flex items-center gap-2.5"
            >
              <Icon className="h-4 w-4 text-graphite" aria-hidden />
              {label}
            </MenuItem>
          ))}
          <MenuSeparator />
          {isGuest ? (
            <MenuItem asChild>
              <Link href="/signin" className="flex items-center gap-2.5">
                <LogIn className="h-4 w-4 text-graphite" aria-hidden />
                Sign in
              </Link>
            </MenuItem>
          ) : (
            <form action={signOutAction}>
              <PendingSubmitButton
                pendingLabel="Signing out…"
                className="flex min-h-10 w-full items-center gap-2.5 rounded-xs px-3 py-2 text-left text-sm text-graphite transition-colors hover:bg-ink/[0.04] hover:text-ink focus-visible:bg-ink/[0.04] focus-visible:outline-none"
              >
                <LogOut className="h-4 w-4" aria-hidden />
                Sign out
              </PendingSubmitButton>
            </form>
          )}
        </MenuContent>
      </Menu>
    </div>
  );
}
