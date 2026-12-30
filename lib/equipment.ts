
/*
 * Formato de um equipamento anunciado, como as telas recebem.
 * Campos vindos do inventário de ações (formulário "Publicar anúncio"):
 * tipo, título, descrição, preço por dia, cidade e localização.
 * Preço por hora (hourly_price), com a diária (daily_price) como teto (decisão de 16/11/2026).
 *
 * Decisões de 09/10/2026:
 * - Fotos: no mínimo 4 e no máximo 10 por anúncio.
 * - Bairro (area) entra no cadastro do equipamento.
 * - Endereço exato só aparece depois que a reserva é confirmada.
 * - Aparecem as duas notas: a do equipamento e a do Host.
 * - Título e descrição ficam no idioma em que o Host escreveu (sem tradução).
 * - Preço por dia: cada Host define o seu. A Hi Scoot só sugere de R$ 30 a R$ 40.
 *   O Rider vê o preço com a taxa da plataforma (15%) somada: ver lib/pricing.ts.
 * - O Host define o horário de retirada e o de devolução do equipamento.
 *   (Futuro, fora do MVP: pontos 24 horas para retirar e devolver a qualquer hora.)
 * - Anúncio (publicado ou recusado) pode ser editado no máximo UMA vez a cada
 *   30 dias desde o último envio (EDIT_INTERVAL_DAYS); a edição volta para a
 *   análise. Reservas já feitas mantêm o preço do dia da reserva.
 * - Dias já reservados e dias bloqueados pelo Host não podem ser reservados
 *   (ver lib/availability.ts).
 */

export const EDIT_INTERVAL_DAYS = 30;

export const MIN_PHOTOS = 2;
export const MAX_PHOTOS = 10;

/**
 * Tipos de equipamento (skate elétrico e jetboard: decisão de 22/10/2026;
 * pranchas de surf e de wakeboard: decisão de 30/12/2026).
 */
export type EquipmentType = "scooter" | "ebike" | "eskate" | "jetboard" | "surfboard" | "wakeboard";

export const equipmentTypes: EquipmentType[] = ["scooter", "ebike", "eskate", "jetboard", "surfboard", "wakeboard"];

/** Jetboard e pranchas (usados na água): só para maiores de 21 anos (o banco também confere). */
export const JETBOARD_MIN_AGE = 21;

/** Tipos só para maiores de 21 anos, com aviso de segurança na reserva e na retirada. */
export const ADULT_ONLY_TYPES: EquipmentType[] = ["jetboard", "surfboard", "wakeboard"];
export const isAdultOnly = (type: EquipmentType) => ADULT_ONLY_TYPES.includes(type);

/** Pranchas: sem preço mínimo por hora, o Host define (decisão de 30/12/2026). */
export const BOARD_TYPES: EquipmentType[] = ["surfboard", "wakeboard"];
export const isBoard = (type: string) => BOARD_TYPES.includes(type as EquipmentType);

/** Texto do aviso de segurança de cada tipo usado na água. */
export function safetyKey(type: EquipmentType): "jetboardSafety" | "surfboardSafety" | "wakeboardSafety" | null {
  if (type === "jetboard") return "jetboardSafety";
  if (type === "surfboard") return "surfboardSafety";
  if (type === "wakeboard") return "wakeboardSafety";
  return null;
}

export type EquipmentHost = {
  id: string;
  full_name: string;
  /** Identidade verificada (documento conferido). */
  verified: boolean;
  /** Ano em que virou Host ("Host desde 2026"). */
  host_since: number;
  /** Nota do Host, calculada a partir das avaliações que ele recebeu. */
  rating: { average: number; count: number } | null;
};

export type Equipment = {
  id: string;
  host_id: string;
  type: EquipmentType;
  title: string;
  description: string;
  /** Diária (teto), em reais: o que o Host recebe por um dia inteiro. */
  daily_price: number;
  /** Preço por hora que o Host recebe (decisão de 16/11/2026). Anúncios antigos: null (diária ÷ horas de atendimento). */
  hourly_price?: number | null;
  city: string;
  /** Bairro mostrado antes da reserva (o endereço exato só depois da confirmação). */
  area: string;
  /** Endereços públicos das fotos (de 4 a 10). Vazio nos exemplos. */
  photos: string[];
  latitude: number;
  longitude: number;
  /** O Host pode marcar como indisponível em "Meus anúncios". */
  is_available: boolean;
  /** Horário de retirada definido pelo Host (HH:MM, horário de Brasília). */
  pickup_time: string;
  /** Horário de devolução definido pelo Host (HH:MM, horário de Brasília). */
  return_time: string;
  /** Nota do equipamento, calculada a partir das avaliações. */
  rating: { average: number; count: number } | null;
  host: EquipmentHost;
};

/** Centro de São Paulo: usado quando a pessoa não compartilha a localização. */
export const FALLBACK_LOCATION = { latitude: -23.5614, longitude: -46.6559 };

/*
 * A busca dos anúncios no banco fica em lib/equipment-db.ts (só no servidor),
 * porque este arquivo também é usado por telas que rodam no navegador.
 */

/** Raio da busca por proximidade, em km (inventário de ações). */
export const SEARCH_RADIUS_KM = 5;
