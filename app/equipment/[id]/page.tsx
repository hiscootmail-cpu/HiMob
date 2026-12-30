import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";

import { EquipmentPhoto } from "@/components/equipment/equipment-photo";
import { MapPinIcon, StarIcon, VerifiedBadgeIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { equipmentSchedule } from "@/lib/availability";
import { todayInSaoPaulo } from "@/lib/booking";
import { getEquipment } from "@/lib/equipment-db";
import { hostHourlyPrice, listedPrice } from "@/lib/pricing";
import { supabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { BookingPanel } from "./booking-panel";

/** Com a Supabase: a pessoa conectada é a dona do anúncio? Já está na lista de espera? */
async function viewerState(equipmentId: string, hostId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { isOwner: false, onWaitlist: false, verification: null, hasBirthDate: false };
  const [{ count }, { data: profile }, { count: waiting }] = await Promise.all([
    supabase
      .from("waitlist")
      .select("equipment_id", { count: "exact", head: true })
      .eq("equipment_id", equipmentId)
      .eq("user_id", user.id),
    supabase.from("profiles").select("identity_status").eq("id", user.id).maybeSingle(),
    supabase.from("identity_submissions").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "pending"),
  ]);
  // Data de nascimento (jetboard e pranchas: só para maiores de 21). Sem o campo no banco ainda, pede na reserva.
  const { data: born } = await supabase.from("profile_private").select("birth_date").eq("id", user.id).maybeSingle();
  return {
    isOwner: user.id === hostId,
    onWaitlist: Boolean(count),
    // Documento só na hora de alugar (decisão de 20/10/2026): "send" = ainda não enviou; "review" = em análise.
    verification: profile?.identity_status === "approved" ? null : waiting ? ("review" as const) : ("send" as const),
    hasBirthDate: Boolean(born?.birth_date),
  };
}

export async function generateMetadata({ params }: PageProps<"/equipment/[id]">): Promise<Metadata> {
  const { id } = await params;
  const equipment = await getEquipment(id);
  if (!equipment) return {};
  const tType = await getTranslations("equipmentType");
  const description = `${tType(equipment.type)} · ${equipment.area}, ${equipment.city}`;
  // Prévia do link do anúncio com a primeira foto (sem fotos, vale a imagem padrão do site).
  return {
    title: equipment.title,
    description,
    openGraph: {
      title: equipment.title,
      description,
      ...(equipment.photos[0] ? { images: [{ url: equipment.photos[0] }] } : {}),
    },
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/** Detalhe do equipamento, com o quadro de reserva embutido. */
export default async function EquipmentPage({ params, searchParams }: PageProps<"/equipment/[id]">) {
  const { id } = await params;
  const { preview } = await searchParams;
  const equipment = await getEquipment(id);
  if (!equipment) notFound();

  const t = await getTranslations("equipment");
  const tType = await getTranslations("equipmentType");
  const format = await getFormatter();
  const price = format.number(listedPrice(hostHourlyPrice(equipment.daily_price, equipment.pickup_time, equipment.return_time, equipment.hourly_price)), { style: "currency", currency: "BRL" });

  // Na demonstração, ?preview=owner mostra a tela como o dono do anúncio vê.
  const { isOwner, onWaitlist, verification, hasBirthDate } = supabaseConfigured()
    ? await viewerState(equipment.id, equipment.host_id)
    : { isOwner: preview === "owner", onWaitlist: false, verification: null, hasBirthDate: false };
  const today = todayInSaoPaulo();
  const schedule = await equipmentSchedule(equipment.id, today);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-4 pb-28 sm:px-6 md:pb-12">
      <Link
        href="/"
        className="inline-flex w-fit items-center gap-2 rounded-md text-sm font-medium text-hs-black outline-none hover:underline focus-visible:ring-4 focus-visible:ring-hs-blue/40"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("backToSearch")}
      </Link>

      {equipment.photos.length ? (
        <div className="flex flex-col gap-2">
          <EquipmentPhoto
            type={equipment.type}
            src={equipment.photos[0]}
            alt={t("photoAlt", { number: 1, title: equipment.title })}
            className="h-56 w-full rounded-lg md:h-96"
          />
          {equipment.photos.length > 1 ? (
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label={t("morePhotos")}>
              {equipment.photos.slice(1).map((src, index) => (
                <li key={src} className="shrink-0">
                  <EquipmentPhoto
                    type={equipment.type}
                    src={src}
                    alt={t("photoAlt", { number: index + 2, title: equipment.title })}
                    className="h-24 w-32 rounded-md md:h-28 md:w-40"
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <EquipmentPhoto type={equipment.type} className="h-56 w-full rounded-lg md:h-80" />
      )}

      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">{tType(equipment.type)}</Badge>
              {equipment.is_available ? null : <Badge tone="neutral">{t("unavailable")}</Badge>}
            </div>
            <h1 className="text-2xl font-bold text-hs-black sm:text-3xl">{equipment.title}</h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              {equipment.rating ? (
                <span className="inline-flex items-center gap-1 text-hs-black">
                  <StarIcon className="size-4" />
                  {format.number(equipment.rating.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                  <span className="text-muted">{t("reviewCount", { count: equipment.rating.count })}</span>
                </span>
              ) : (
                <span className="text-muted">{t("noReviews")}</span>
              )}
              <span className="text-muted">·</span>
              <span className="inline-flex items-center gap-1 text-muted">
                <MapPinIcon className="size-4" />
                {equipment.area}, {equipment.city}
              </span>
            </p>
          </header>

          <Link
            href={`/profile/${equipment.host_id}`}
            className="flex items-center gap-3 rounded-lg border border-line p-4 text-hs-black outline-none hover:bg-surface focus-visible:ring-4 focus-visible:ring-hs-blue/40"
          >
            <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-purple-soft text-base font-bold text-on-purple">
              {initials(equipment.host.full_name)}
            </span>
            <span className="flex flex-col">
              <span className="flex items-center gap-1 text-base font-semibold text-hs-black">
                {t("hostedBy", { name: equipment.host.full_name })}
                {equipment.host.verified ? <VerifiedBadgeIcon className="size-5" title={t("verifiedHost")} /> : null}
              </span>
              <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                {equipment.host.rating ? (
                  <span className="inline-flex items-center gap-1 text-hs-black">
                    <StarIcon className="size-4" />
                    {format.number(equipment.host.rating.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    <span className="text-muted">{t("hostReviewCount", { count: equipment.host.rating.count })}</span>
                  </span>
                ) : (
                  <span className="text-muted">{t("hostNoReviews")}</span>
                )}
                <span className="text-muted">·</span>
                <span className="text-muted">{t("hostSince", { year: equipment.host.host_since })}</span>
              </span>
            </span>
          </Link>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold text-hs-black">{t("about")}</h2>
            <p className="text-base whitespace-pre-line text-hs-black">{equipment.description}</p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold text-hs-black">{t("whereTitle")}</h2>
            <p className="text-base text-hs-black">
              {equipment.area}, {equipment.city}
            </p>
            <p className="text-sm text-hs-black">
              {t("hours", { pickup: equipment.pickup_time, return: equipment.return_time })}
            </p>
            <p className="text-sm text-muted">{t("whereNote")}</p>
          </section>
        </div>

        <aside id="reservar" aria-label={t("bookingLabel")} className="scroll-mt-20">
          <div className="rounded-lg border border-line bg-hs-white p-5 shadow-sm md:sticky md:top-20">
            <BookingPanel equipment={equipment} today={today} isOwner={isOwner} schedule={schedule} onWaitlist={onWaitlist} verification={verification} hasBirthDate={hasBirthDate} />
          </div>
        </aside>
      </div>

      {/* Celular: barra fixa com preço e atalho para o quadro de reserva. */}
      {isOwner ? null : (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-hs-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3">
            <p className="text-hs-black">
              <span className="text-lg font-bold text-hs-black">{price}</span>
              <span className="text-sm text-muted"> {t("perHourPlusFee")}</span>
            </p>
            <a
              href="#reservar"
              className="inline-flex h-11 items-center rounded-full bg-hs-green px-6 text-base font-semibold text-on-green outline-none focus-visible:ring-4 focus-visible:ring-hs-blue/40"
            >
              {equipment.is_available ? t("reserve") : t("seeOptions")}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
