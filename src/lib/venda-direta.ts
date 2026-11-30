import { brl } from "@/lib/vendabot";

export type Condition = "novo" | "seminovo" | "usado";
export type SaleStatus = "active" | "paused" | "sold";

export const CONDITIONS: { value: Condition; label: string }[] = [
  { value: "novo", label: "Novo" },
  { value: "seminovo", label: "Seminovo" },
  { value: "usado", label: "Usado" },
];

export const SALE_STATUS_LABEL: Record<SaleStatus, string> = {
  active: "Ativo",
  paused: "Pausado",
  sold: "Vendido",
};

// Fator sobre o preço de loja: [máximo, médio, mínimo]
const FACTORS: Record<Condition, [number, number, number]> = {
  novo: [0.95, 0.85, 0.75],
  seminovo: [0.8, 0.7, 0.6],
  usado: [0.65, 0.55, 0.45],
};

const round = (value: number) => (value >= 100 ? Math.round(value / 10) * 10 : Math.round(value));

export function parseMoney(value: string) {
  const normalized = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function suggestPrices(storePrice: number, condition: Condition) {
  if (!Number.isFinite(storePrice) || storePrice <= 0) return null;
  const [a, b, c] = FACTORS[condition];
  return { max: round(storePrice * a), mid: round(storePrice * b), min: round(storePrice * c) };
}

export function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "");
}

export function whatsappLink(digits: string, productName: string) {
  const normalized = normalizePhone(digits);
  const full = normalized.length <= 11 ? `55${normalized}` : normalized;
  const msg = encodeURIComponent(`Olá! Vi seu anúncio do ${productName}. Ainda está disponível?`);
  return `https://wa.me/${full}?text=${msg}`;
}

export function validateSaleInput(input: {
  name: string;
  max: number;
  mid: number;
  min: number;
  phone: string;
}) {
  if (!input.name.trim()) return "Coloque o nome do produto.";
  if (![input.max, input.mid, input.min].every((price) => Number.isFinite(price) && price > 0)) {
    return "Preencha os três preços com valores maiores que zero.";
  }
  if (!(input.min <= input.mid && input.mid <= input.max)) {
    return "Confira os preços: o mínimo não pode passar do médio, e o médio não pode passar do máximo.";
  }
  const digits = normalizePhone(input.phone);
  if (digits.length < 10 || digits.length > 13) {
    return "Informe seu WhatsApp com DDD para os compradores falarem com você.";
  }
  return null;
}

export function saleStatusChanges(status: SaleStatus, soldAt = new Date().toISOString()) {
  if (status === "sold") return { sale_status: status, sold_at: soldAt };
  return { sale_status: status, sold_at: null };
}

export function asCondition(value: string | null | undefined): Condition {
  return CONDITIONS.some((condition) => condition.value === value) ? (value as Condition) : "usado";
}

export function asSaleStatus(value: string | null | undefined): SaleStatus {
  return value === "paused" || value === "sold" ? value : "active";
}

export function storagePathFromUrl(url: string, userId: string) {
  const marker = "/product-images/";
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const path = decodeURIComponent(url.slice(index + marker.length).split("?")[0] ?? "");
  return path.startsWith(`${userId}/`) ? path : null;
}

export function buildListingText(p: {
  name: string;
  condition: Condition;
  category: string;
  details: string;
  city: string;
  prices: { max: number; mid: number };
}) {
  const cond = CONDITIONS.find((condition) => condition.value === p.condition)?.label ?? "";
  const lines = p.details
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return [
    `📦 ${p.name} — ${cond}`,
    "",
    ...(lines.length ? ["✅ Detalhes:", ...lines.map((line) => `• ${line}`), ""] : []),
    p.prices.mid
      ? `💰 ${p.prices.max > p.prices.mid ? `De ${brl(p.prices.max)} por ` : ""}${brl(p.prices.mid)}`
      : "",
    p.city ? `📍 ${p.city}` : "",
    `🏷️ Categoria: ${p.category}`,
    "",
    "Aceito propostas! Chama no WhatsApp 👇",
  ]
    .filter((line, index, array) => !(line === "" && array[index - 1] === ""))
    .join("\n")
    .trim();
}
