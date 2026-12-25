"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ProofShiftHomepage } from "@/components/home/ProofShiftHomepage";

export default function HomePage() {
  const router = useRouter();
  const { user, loading, authError, signIn, enterDemo } = useAuthSession();

  useEffect(() => {
    router.prefetch("/cases/CASE-ECU-BRK-884");
  }, [router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="rounded-[10px] border border-outline bg-surface px-6 py-4 text-[14px] text-surface-secondary">
          Loading ProofShift Recovery Desk...
        </div>
      </div>
    );
  }

  return (
    <ProofShiftHomepage
      isAuthenticated={Boolean(user)}
      authError={authError}
      onOpenWorkspace={() => {
        router.push("/cases/CASE-ECU-BRK-884");
      }}
      onEnterDemo={async () => {
        if (user) {
          router.push("/cases/CASE-ECU-BRK-884");
          return;
        }
        await enterDemo({ persona: "ANALYST" });
        router.push("/cases/CASE-ECU-BRK-884");
      }}
      onStartGuidedDemo={async () => {
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem("proofshift_guided_active", "1");
          window.sessionStorage.setItem("proofshift_guided_step", "0");
        }
        if (!user) {
          await enterDemo({ persona: "ANALYST" });
        }
        router.push("/cases/CASE-ECU-BRK-884?guided=1");
      }}
      onSignIn={async (email, password) => {
        await signIn(email, password);
        router.push("/cases/CASE-ECU-BRK-884");
      }}
    />
  );
}
