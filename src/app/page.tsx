"use client";

import { useRouter } from "next/navigation";
import { useAuthSession } from "@/hooks/useAuthSession";
import { ProofShiftHomepage } from "@/components/home/ProofShiftHomepage";

export default function HomePage() {
  const router = useRouter();
  const { user, loading, authError, signIn, enterDemo } = useAuthSession();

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
      onSignIn={async (email, password) => {
        await signIn(email, password);
        router.push("/cases/CASE-ECU-BRK-884");
      }}
    />
  );
}
