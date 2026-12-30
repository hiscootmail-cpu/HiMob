"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import type { ListingState } from "@/app/host/equipment/actions";
import { CheckCircleIcon } from "@/components/icons";
import { EquipmentTypeIcon } from "@/components/equipment/equipment-type-icon";
import { CityField } from "@/components/city-field";
import { AvailabilityEditor } from "@/components/host/availability-editor";
import { PhotoPicker } from "@/components/host/photo-picker";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { parseCityValue, type ChosenCity } from "@/lib/br-cities";
import { MAX_PHOTOS, MIN_PHOTOS, type EquipmentType } from "@/lib/equipment";
import { PHOTO_MAX_MB } from "@/lib/handoff";
import {
  DAILY_MAX,
  DESCRIPTION_MAX,
  HOURLY_MIN,
  PRICE_MAX,
  TITLE_MAX,
  parsePrice,
  readListingForm,
  validateListing,
  type ListingError,
  type ListingErrors,
  type ListingField,
} from "@/lib/listing";
import { PLATFORM_FEE_PERCENT, listedPrice, riderTotalPrice, suggestedHourly } from "@/lib/pricing";
import { uploadOwnFiles } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";

export type ListingDefaults = {
  type: EquipmentType;
  title: string;
  description: string;
  daily_price: number;
  /** Preço por hora (anúncios antigos: diária ÷ horas de atendimento). */
  hourly_price: number;
  city: string;
  area: string;
  pickup_address: string;
  latitude: number;
  longitude: number;
  pickup_time: string;
  return_time: string;
};

type ListingFormProps = {
  /** Ação do servidor (criar ou editar). */
  action: (prev: ListingState, formData: FormData) => Promise<ListingState>;
  mode: "new" | "edit";
  defaults?: ListingDefaults;
  /** Cidade já escolhida da lista (na edição, a do anúncio; no novo, a cidade onde a pessoa mora). */
  cityPick?: ChosenCity | null;
  /** Dias disponíveis: no anúncio novo vão junto com o formulário; na edição, salvam na hora. */
  days?: { listingId?: string; today: string; initial: string[]; booked: string[]; weekly?: number[] };
};

type LocationStatus = "idle" | "locating" | "saved" | "denied";

/** Formulário do anúncio: o mesmo para criar e para editar. */
/** Rascunho do anúncio novo, guardado no aparelho (decisão de 22/10/2026). As fotos não entram. */
const DRAFT_KEY = "hs-listing-draft-v1";
const DRAFT_FIELDS = [
  "type", "title", "description", "hourly_price", "daily_price", "city", "area", "pickup_address", "pickup_time", "return_time",
  "available_days", "available_days_weekly",
] as const;
type Draft = Partial<Record<(typeof DRAFT_FIELDS)[number], string>>;

function readDraft(): Draft | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    return parsed && Object.values(parsed).some((v) => v && v !== "[]") ? parsed : null;
  } catch {
    return null;
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Sem acesso ao armazenamento do aparelho: nada a apagar.
  }
}

/**
 * Formulário do anúncio. No anúncio novo, o que a pessoa preenche fica salvo
 * no aparelho como rascunho e volta quando ela abrir de novo.
 */
export function ListingForm(props: ListingFormProps) {
  const t = useTranslations("host.form");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [version, setVersion] = useState(0);
  const isNew = props.mode === "new";

  // Lê o rascunho só no navegador (depois da primeira tela, para não dar diferença com o servidor).
  useEffect(() => {
    if (!isNew) return;
    const found = readDraft();
    if (!found) return;
    const timer = setTimeout(() => {
      setDraft(found);
      setVersion((v) => v + 1);
    }, 0);
    return () => clearTimeout(timer);
  }, [isNew]);

  return (
    <div className="flex flex-col gap-4">
      {draft ? (
        <div role="status" className="flex flex-col gap-2 rounded-md bg-blue-soft px-4 py-3 text-sm text-on-blue sm:flex-row sm:items-center">
          <span className="flex-1">{t("draftRestored")}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              clearDraft();
              setDraft(null);
              setVersion((v) => v + 1);
            }}
          >
            {t("draftDiscard")}
          </Button>
        </div>
      ) : null}
      <ListingFormInner key={version} {...props} draft={draft} />
    </div>
  );
}

function parseList<T>(value: string | undefined, fallback: T[]): T[] {
  try {
    const parsed: unknown = JSON.parse(value ?? "");
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function ListingFormInner({ action, mode, defaults, cityPick = null, days, draft }: ListingFormProps & { draft: Draft | null }) {
  const t = useTranslations("host.form");
  const format = useFormatter();
  const money = (value: number) => format.number(value, { style: "currency", currency: "BRL" });
  const formRef = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState(action, {} as ListingState);
  const tDays = useTranslations("host.availability");

  const [type, setType] = useState<EquipmentType | "">(defaults?.type ?? ((draft?.type as EquipmentType | undefined) || ""));
  const asText = (value: number) => String(value).replace(".", ",");
  const [hourlyText, setHourlyText] = useState(defaults ? asText(defaults.hourly_price) : (draft?.hourly_price ?? ""));
  const [dailyText, setDailyText] = useState(defaults ? asText(defaults.daily_price) : (draft?.daily_price ?? ""));
  const draftCity = draft?.city ? parseCityValue(draft.city) : null;
  // Cidade escolhida: define a faixa de preço sugerida (capital ou interior).
  const [chosenCity, setChosenCity] = useState<ChosenCity | null>(draftCity ?? cityPick);
  const [photos, setPhotos] = useState<File[]>([]);
  const [coords, setCoords] = useState(defaults ? { lat: defaults.latitude, lng: defaults.longitude } : null);
  const [location, setLocation] = useState<LocationStatus>(defaults ? "saved" : "idle");
  const [local, setLocal] = useState<{ submission: unknown; errors: ListingErrors }>({ submission: state, errors: {} });
  const [uploading, setUploading] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);

  const errors = local.submission === state ? local.errors : (state.errors ?? {});
  const clear = (field: ListingField) => {
    if (errors[field]) setLocal({ submission: state, errors: { ...errors, [field]: undefined } });
  };
  const message = (field: ListingField) => {
    const key: ListingError | undefined = errors[field];
    if (!key) return undefined;
    return t(`errors.${key}`, {
      min: MIN_PHOTOS,
      max: field === "title" ? TITLE_MAX : field === "description" ? DESCRIPTION_MAX : MAX_PHOTOS,
      size: PHOTO_MAX_MB,
      price: PRICE_MAX,
      minPrice: HOURLY_MIN,
    });
  };

  const hourly = parsePrice(hourlyText);
  const daily = dailyText.trim() ? parsePrice(dailyText, DAILY_MAX) : null;
  const suggestion = type ? suggestedHourly(type, chosenCity?.city ?? null, chosenCity?.uf ?? null) : null;

  function locate() {
    if (!("geolocation" in navigator)) {
      setLocation("denied");
      return;
    }
    setLocation("locating");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocation("saved");
        clear("location");
      },
      () => setLocation("denied"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  // Anúncio novo: guarda o rascunho no aparelho a cada poucos segundos.
  useEffect(() => {
    if (mode !== "new") return;
    const timer = setInterval(() => {
      const form = formRef.current;
      if (!form) return;
      const data = new FormData(form);
      const next: Draft = {};
      for (const field of DRAFT_FIELDS) {
        const value = data.get(field);
        if (typeof value === "string" && value && value !== "[]") next[field] = value;
      }
      try {
        if (Object.keys(next).length) localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      } catch {
        // Sem espaço ou sem permissão no aparelho: segue sem rascunho.
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [mode]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    // Envio manual: o formulário não é limpo e as fotos escolhidas continuam.
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.delete("photos");
    photos.forEach((photo) => formData.append("photos", photo));

    const found = validateListing(readListingForm(formData, mode === "edit"));
    setLocal({ submission: state, errors: found });
    if (Object.keys(found).length) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus());
      return;
    }
    if (supabaseConfigured() && photos.length) {
      // Fotos vão direto do navegador para a pasta do Host na Supabase
      // (o servidor do site tem limite de tamanho de envio).
      setUploadFailed(false);
      setUploading(true);
      const paths = await uploadOwnFiles("equipment-photos", "anuncio", photos);
      setUploading(false);
      if (!paths) {
        setUploadFailed(true);
        return;
      }
      formData.delete("photos");
      formData.set("photo_paths", JSON.stringify(paths));
    }
    // Enviado: o rascunho não é mais necessário (se der erro, o formulário continua preenchido).
    if (mode === "new") clearDraft();
    startTransition(() => submit(formData));
  }

  const types: { value: EquipmentType; icon: React.ReactNode }[] = [
    { value: "scooter", icon: <EquipmentTypeIcon type="scooter" className="size-7" /> },
    { value: "ebike", icon: <EquipmentTypeIcon type="ebike" className="size-7" /> },
    { value: "eskate", icon: <EquipmentTypeIcon type="eskate" className="size-7" /> },
    { value: "jetboard", icon: <EquipmentTypeIcon type="jetboard" className="size-7" /> },
    { value: "surfboard", icon: <EquipmentTypeIcon type="surfboard" className="size-7" /> },
    { value: "wakeboard", icon: <EquipmentTypeIcon type="wakeboard" className="size-7" /> },
  ];

  const sectionClass = "flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-hs-white p-4 sm:p-5";
  const textareaClass =
    "w-full rounded-md border border-line bg-hs-white px-4 py-3 text-base text-hs-black outline-none placeholder:text-muted hover:border-hs-black/30 focus-visible:border-hs-blue focus-visible:ring-4 focus-visible:ring-hs-blue/25 aria-invalid:border-error-line";

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {/* 1. Equipamento */}
      <section className={sectionClass} aria-labelledby="sec-equipment">
        <h2 id="sec-equipment" className="text-lg font-semibold text-hs-black">
          {t("sectionEquipment")}
        </h2>
        <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={errors.type ? "type-message" : undefined}>
          <legend className="mb-1 text-sm font-medium text-hs-black">{t("typeLabel")}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {types.map((option) => (
              <label
                key={option.value}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border-2 p-4 transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-hs-blue/40",
                  type === option.value
                    ? "border-hs-green bg-green-soft"
                    : errors.type
                      ? "border-error-line bg-hs-white"
                      : "border-line bg-hs-white hover:bg-surface",
                )}
              >
                <input
                  type="radio"
                  name="type"
                  value={option.value}
                  checked={type === option.value}
                  onChange={() => {
                    setType(option.value);
                    clear("type");
                  }}
                  data-invalid={errors.type ? true : undefined}
                  className="size-5 accent-hs-green"
                />
                <span className="text-hs-black">{option.icon}</span>
                <span className="text-base font-semibold text-hs-black">{t(`types.${option.value}`)}</span>
              </label>
            ))}
          </div>
          {errors.type ? (
            <p id="type-message" role="alert" className="text-sm text-error">
              {t("errors.typeRequired")}
            </p>
          ) : null}
        </fieldset>

        <TextField
          name="title"
          label={t("titleLabel")}
          placeholder={t("titlePlaceholder")}
          defaultValue={defaults?.title ?? draft?.title}
          maxLength={TITLE_MAX}
          hint={t("titleHint")}
          error={message("title")}
          onChange={() => clear("title")}
        />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="listing-description" className="text-sm font-medium text-hs-black">
            {t("descriptionLabel")}
          </label>
          <textarea
            id="listing-description"
            name="description"
            rows={5}
            maxLength={DESCRIPTION_MAX}
            defaultValue={defaults?.description ?? draft?.description}
            placeholder={t("descriptionPlaceholder")}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby="listing-description-message"
            onChange={() => clear("description")}
            className={textareaClass}
          />
          <p id="listing-description-message" role={errors.description ? "alert" : undefined} className={cn("text-sm", errors.description ? "text-error" : "text-muted")}>
            {message("description") ?? t("descriptionHint")}
          </p>
        </div>
      </section>

      {/* 2. Fotos */}
      <section className={sectionClass} aria-label={t("photosLabel")}>
        <PhotoPicker
          files={photos}
          onChange={(next) => {
            setPhotos(next);
            clear("photos");
          }}
          error={message("photos")}
          note={mode === "edit" ? t("photosKeepNote") : undefined}
        />
      </section>

      {/* 3. Preço */}
      <section className={sectionClass} aria-labelledby="sec-price">
        <h2 id="sec-price" className="text-lg font-semibold text-hs-black">
          {t("sectionPrice")}
        </h2>
        {/* Preço por hora (base) e diária como teto (decisão de 16/11/2026). */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            name="hourly_price"
            label={t("hourlyLabel")}
            inputMode="decimal"
            autoComplete="off"
            placeholder="30,00"
            value={hourlyText}
            onChange={(event) => {
              setHourlyText(event.currentTarget.value);
              clear("hourly_price");
            }}
            error={message("hourly_price")}
          />
          <TextField
            name="daily_price"
            label={t("dailyLabel")}
            inputMode="decimal"
            autoComplete="off"
            placeholder={hourly ? asText(Math.round(hourly * 6 * 100) / 100) : "150,00"}
            value={dailyText}
            onChange={(event) => {
              setDailyText(event.currentTarget.value);
              clear("daily_price");
            }}
            hint={t("dailyHint")}
            error={message("daily_price")}
          />
        </div>
        <p className="rounded-md bg-blue-soft px-4 py-3 text-sm text-on-blue">
          {type === "jetboard"
            ? t("suggestionJetboard")
            : type === "surfboard" || type === "wakeboard"
              ? t("suggestionBoard")
              : suggestion
              ? t(suggestion.tier === "capital" ? "suggestionCapital" : suggestion.min === suggestion.max ? "suggestionInteriorMin" : "suggestionInterior", {
                  city: chosenCity ? chosenCity.city : t("yourCity"),
                  min: money(suggestion.min),
                  max: money(suggestion.max),
                  daily: money(suggestion.min * suggestion.dailyHours),
                })
              : t("suggestionPickType")}
        </p>
        {type === "wakeboard" ? (
          <p role="note" className="rounded-md bg-surface px-4 py-3 text-sm text-hs-black">
            {t("wakeboardOnlyBoard")}
          </p>
        ) : null}
        <div className="flex flex-col gap-1 rounded-md bg-surface p-4" aria-live="polite">
          {hourly ? (
            <>
              <p className="text-base text-hs-black">
                {t.rich("riderSeesHourly", {
                  price: money(listedPrice(hourly)),
                  strong: (chunks) => <strong className="font-bold">{chunks}</strong>,
                })}
              </p>
              <p className="text-sm text-hs-black">{t("riderPaysHourly", { total: money(riderTotalPrice(hourly)), percent: PLATFORM_FEE_PERCENT })}</p>
              <p className="text-sm font-semibold text-hs-black">{t("youReceiveHourly", { price: money(hourly) })}</p>
              <p className="text-sm text-muted">
                {daily
                  ? t("dailyPreview", { daily: money(daily), listed: money(listedPrice(daily)), total: money(riderTotalPrice(daily)) })
                  : t("dailyPreviewEmpty")}
              </p>
              <p className="text-xs text-muted">
                {t("feesExplained", { percent: PLATFORM_FEE_PERCENT, fee: money(Math.round((riderTotalPrice(hourly) - hourly) * 100) / 100) })}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">{t("pricePreviewEmptyHourly", { percent: PLATFORM_FEE_PERCENT })}</p>
          )}
        </div>
      </section>

      {/* 4. Onde e quando */}
      <section className={sectionClass} aria-labelledby="sec-where">
        <h2 id="sec-where" className="text-lg font-semibold text-hs-black">
          {t("sectionWhere")}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Cidade da lista oficial (com estado): "Jaguariuna" e "Jaguariúna" viram a mesma cidade. */}
          <CityField
            name="city"
            label={t("cityLabel")}
            defaultValue={draftCity ?? cityPick}
            error={message("city") ? t("errors.cityPick") : undefined}
            onChange={(city) => {
              setChosenCity(city);
              clear("city");
            }}
          />
          <TextField
            name="area"
            label={t("areaLabel")}
            placeholder={t("areaPlaceholder")}
            defaultValue={defaults?.area ?? draft?.area}
            hint={t("areaHint")}
            error={message("area")}
            onChange={() => clear("area")}
          />
        </div>
        <TextField
          name="pickup_address"
          label={t("addressLabel")}
          autoComplete="street-address"
          placeholder={t("addressPlaceholder")}
          defaultValue={defaults?.pickup_address ?? draft?.pickup_address}
          hint={t("addressHint")}
          error={message("pickup_address")}
          onChange={() => clear("pickup_address")}
        />

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-hs-black">{t("locationLabel")}</p>
          <p className="text-sm text-muted">{t("locationHelp")}</p>
          <input type="hidden" name="latitude" value={coords?.lat ?? ""} />
          <input type="hidden" name="longitude" value={coords?.lng ?? ""} />
          <Button
            type="button"
            variant="outline"
            onClick={locate}
            loading={location === "locating"}
            aria-invalid={errors.location ? true : undefined}
            aria-describedby="location-message"
            className={cn("w-full sm:w-fit", errors.location && "border-error-line")}
          >
            <LocateFixed aria-hidden />
            {location === "saved" ? t("locationUpdate") : t("locationUse")}
          </Button>
          {/* Localização é opcional: sem ela, o servidor usa o endereço de retirada (decisão de 20/10/2026). */}
          <p
            id="location-message"
            role={errors.location ? "alert" : "status"}
            className={cn("flex items-center gap-2 text-sm", errors.location ? "text-error" : location === "denied" ? "text-muted" : "text-hs-black")}
          >
            {location === "saved" && !errors.location ? <CheckCircleIcon className="size-4 text-on-green" /> : null}
            {errors.location
              ? message("location")
              : location === "denied"
                ? t("locationDenied")
                : location === "saved"
                  ? t("locationSaved")
                  : null}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            name="pickup_time"
            type="time"
            label={t("pickupTimeLabel")}
            defaultValue={defaults?.pickup_time ?? draft?.pickup_time}
            error={message("pickup_time")}
            onChange={() => clear("pickup_time")}
          />
          <TextField
            name="return_time"
            type="time"
            label={t("returnTimeLabel")}
            defaultValue={defaults?.return_time ?? draft?.return_time}
            error={message("return_time")}
            onChange={() => clear("return_time")}
          />
        </div>
        <p className="text-sm text-muted">{t("timesHint")}</p>
      </section>

      {/* 5. Dias disponíveis (decisão de 21/10/2026: já no anúncio, sem página separada) */}
      {days ? (
        <section className={sectionClass} aria-labelledby="sec-days">
          <div className="flex flex-col gap-1">
            <h2 id="sec-days" className="text-lg font-semibold text-hs-black">
              {tDays("title")}
            </h2>
            <p className="text-sm text-muted">{days.listingId ? t("daysHintEdit") : t("daysHintNew")}</p>
          </div>
          <AvailabilityEditor
            listingId={days.listingId}
            name={days.listingId ? undefined : "available_days"}
            today={days.today}
            initial={draft ? parseList<string>(draft.available_days, days.initial) : days.initial}
            booked={days.booked}
            weekly={draft ? parseList<number>(draft.available_days_weekly, days.weekly ?? []) : days.weekly}
          />
        </section>
      ) : null}

      {state.error || uploadFailed ? (
        <p role="alert" className="text-sm text-error">
          {uploadFailed ? t("errors.uploadFailed") : t(`errors.${state.error ?? "notAllowed"}`)}
        </p>
      ) : Object.values(errors).some(Boolean) ? (
        <p role="alert" className="text-sm text-error">
          {t("errors.summary")}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button type="submit" size="lg" loading={pending || uploading} className="w-full sm:w-fit sm:self-end">
          {mode === "edit" ? t("submitEdit") : t("submitNew")}
        </Button>
        <p className="text-sm text-muted sm:text-right">{mode === "edit" ? t("reviewNoteEdit") : t("reviewNoteNew")}</p>
      </div>
    </form>
  );
}
