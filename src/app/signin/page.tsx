import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/server/auth";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { buttonVariants } from "@/components/ui/button";
import { ErrorNotice } from "@/components/ui/error-notice";
import { Wordmark } from "@/components/wordmark";
import { beginSelectedBetaSignIn } from "@/app/signin/actions";
import { prisma } from "@/db/client";
import { getPostAuthDestination } from "@/server/onboarding";

export const metadata: Metadata = {
  title: "Sign in",
  alternates: { canonical: "/signin" },
};

// Custom sign-in page (Auth.js `pages.signIn`). Lichess needs no secret, so it is
// always offered; Google appears only when configured.
function signInErrorCopy(code: string | undefined) {
  if (code === "AccessDenied") {
    return {
      heading: "Access denied",
      message:
        "This account could not sign in. Try again, or use another account.",
    };
  }
  if (code === "OAuthAccountNotLinked") {
    return {
      heading: "Use the original sign-in method",
      message:
        "This email already belongs to an account created with another provider. Sign in the same way you did before.",
    };
  }
  if (code === "Configuration") {
    return {
      heading: "Sign-in is temporarily unavailable",
      message: "Something is wrong on our side. Try again later.",
    };
  }
  if (code) {
    return {
      heading: "Sign-in did not finish",
      message:
        "The provider did not complete sign-in. Your account is unchanged, so try again.",
    };
  }
  return null;
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (session?.user) {
    redirect(await getPostAuthDestination(prisma, session.user.id));
  }
  const params = await searchParams;
  const signInError = signInErrorCopy(params.error);

  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="settle w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-4 text-center">
          <Wordmark href="/" />
          <h1 className="font-serif text-3xl font-semibold tracking-tight">
            Sign in
          </h1>
          <p className="text-graphite text-sm leading-relaxed">
            Keep your training on every device. What you did in this browser
            moves to your account.
          </p>
        </div>

        {signInError && (
          <ErrorNotice
            className="mb-4"
            heading={signInError.heading}
            message={signInError.message}
          />
        )}

        <div className="bg-card rounded-lg border p-6 shadow-sheet">
          <form action={beginSelectedBetaSignIn}>
            <div className="grid gap-3">
              <PendingSubmitButton
                name="provider"
                value="lichess"
                pendingLabel="Opening Lichess…"
                className={buttonVariants({ size: "lg", className: "w-full" })}
              >
                Continue with Lichess
              </PendingSubmitButton>
              {googleEnabled && (
                <PendingSubmitButton
                  name="provider"
                  value="google"
                  pendingLabel="Opening Google…"
                  className={buttonVariants({
                    variant: "outline",
                    size: "lg",
                    className: "w-full",
                  })}
                >
                  Continue with Google
                </PendingSubmitButton>
              )}
            </div>
          </form>

          <p className="mt-5 border-t border-line pt-4 text-center text-sm leading-relaxed text-graphite">
            <Link
              href="/onboarding"
              className="text-ink underline underline-offset-4"
            >
              Train without an account
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
