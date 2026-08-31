"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { signUpAction } from "./actions";

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState(signUpAction, undefined);

  return (
    <Card className="w-[420px] p-9">
      <h1 className="text-[26px] font-extrabold tracking-tight text-text-strong">
        Create your account
      </h1>
      <p className="mt-1 text-sm text-text-secondary">
        Start organizing your money into financial boxes.
      </p>

      <form action={formAction} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-label text-text-muted">
            Name
          </span>
          <input
            name="name"
            type="text"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-label text-text-muted">
            Email
          </span>
          <input
            name="email"
            type="email"
            required
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-label text-text-muted">
            Password
          </span>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            className="rounded-lg border border-border-default px-3.5 py-3 text-[15px]"
          />
        </label>

        {state?.error ? (
          <p className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-600">
            {state.error}
          </p>
        ) : null}

        <Button type="submit" size="lg" fullWidth disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-text-secondary">
        Already have an account?{" "}
        <Link href="/sign-in" className="text-text-link">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
