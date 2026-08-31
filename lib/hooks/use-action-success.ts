"use client";

import { useEffect, useRef } from "react";

export function useActionSuccess(
  pending: boolean,
  hasError: boolean,
  onSuccess: () => void,
) {
  const wasPending = useRef(false);

  useEffect(() => {
    if (wasPending.current && !pending && !hasError) {
      onSuccess();
    }
    wasPending.current = pending;
  });
}
