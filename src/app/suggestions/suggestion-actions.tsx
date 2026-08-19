"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const APPLIABLE_TYPES = new Set(["CREATIVE_FATIGUE", "HIGH_CPA", "LOW_CTR"]);

export function SuggestionActions({ id, type }: { id: string; type: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);

  async function act(action: "approve" | "dismiss" | "apply") {
    setPending(action);
    try {
      const res = await fetch(`/api/suggestions/${id}/${action}`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.error ?? `Falha ao ${action} a sugestão.`);
        return;
      }
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex gap-2">
      <button
        onClick={() => act("approve")}
        disabled={pending !== null}
        className="rounded border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-50 disabled:opacity-50"
      >
        {pending === "approve" ? "..." : "Aprovar"}
      </button>
      {APPLIABLE_TYPES.has(type) && (
        <button
          onClick={() => {
            if (confirm("Isso vai pausar o anúncio/conjunto diretamente na Meta. Continuar?")) act("apply");
          }}
          disabled={pending !== null}
          className="rounded bg-neutral-900 px-3 py-1 text-xs text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {pending === "apply" ? "..." : "Aplicar (pausar)"}
        </button>
      )}
      <button
        onClick={() => act("dismiss")}
        disabled={pending !== null}
        className="rounded px-3 py-1 text-xs text-neutral-500 hover:bg-neutral-50 disabled:opacity-50"
      >
        {pending === "dismiss" ? "..." : "Dispensar"}
      </button>
    </div>
  );
}
