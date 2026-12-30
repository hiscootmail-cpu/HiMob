import { LifeBuoy } from "lucide-react";
import { useTranslations } from "next-intl";

import { JETBOARD_MIN_AGE, safetyKey, type EquipmentType } from "@/lib/equipment";

/**
 * Aviso de segurança dos equipamentos usados na água, na reserva e na retirada:
 * jetboard (decisão de 22/10/2026), pranchas de surf e de wakeboard (decisão de 30/12/2026).
 */
export function WaterSafety({ type }: { type: EquipmentType }) {
  const t = useTranslations("equipment");
  const key = safetyKey(type);
  if (!key) return null;
  return (
    <p role="note" className="flex gap-2 rounded-md bg-surface px-4 py-3 text-sm text-hs-black">
      <LifeBuoy className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{t(key, { age: JETBOARD_MIN_AGE })}</span>
    </p>
  );
}
