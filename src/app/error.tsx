"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("Application route failed", { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-fraunces text-h3 text-neutral-900 dark:text-cornsilk-100">
        Something went wrong
      </h1>
      <p className="text-neutral-600 dark:text-neutral-400">
        We could not load this page. Your cart and entered information are still safe.
      </p>
      <Button type="button" variant="primary" onClick={() => unstable_retry()}>
        Try again
      </Button>
    </div>
  );
}
