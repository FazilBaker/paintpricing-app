"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { readHandoff } from "@/lib/calc-handoff";

/**
 * Login and email confirmation land on the dashboard. If the painter brought an
 * estimate over from the free calculator, take them straight to the builder,
 * where it is waiting. The builder consumes it, so this fires once.
 */
export function CalcHandoffRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (readHandoff()) router.replace("/quotes/new");
  }, [router]);
  return null;
}
