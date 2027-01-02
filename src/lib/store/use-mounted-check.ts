"use client";

import { useCallback, useEffect, useRef } from "react";

/** Prevent follow-up navigation or printing after the user leaves a form/scope. */
export function useMountedCheck() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return useCallback(() => mounted.current, []);
}
