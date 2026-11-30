import { describe, expect, it } from "vitest";
import { generateSalesMessage, type Product } from "./vendabot";
import {
  parseMoney,
  saleStatusChanges,
  storagePathFromUrl,
  suggestPrices,
  validateSaleInput,
  whatsappLink,
} from "./venda-direta";

const validSale = { name: "iPhone 12", max: 2500, mid: 2000, min: 1800, phone: "(31) 99999-9999" };

describe("venda direta", () => {
  it("aceita preço digitado com vírgula", () => {
    expect(parseMoney("1999,90")).toBe(1999.9);
  });

  it("exige nome e três preços positivos", () => {
    expect(validateSaleInput({ ...validSale, name: "" })).toMatch(/nome/);
    expect(validateSaleInput({ ...validSale, min: 0 })).toMatch(/maiores que zero/);
  });

  it("mantém mínimo, médio e máximo na ordem correta", () => {
    expect(validateSaleInput({ ...validSale, min: 2100 })).toMatch(/Confira os preços/);
    expect(validateSaleInput(validSale)).toBeNull();
  });

  it("exige WhatsApp com DDD", () => {
    expect(validateSaleInput({ ...validSale, phone: "99999" })).toMatch(/WhatsApp com DDD/);
  });

  it("sugere os três preços de um produto usado", () => {
    expect(suggestPrices(1000, "usado")).toEqual({ max: 650, mid: 550, min: 450 });
  });

  it("monta contato brasileiro sem expor o preço mínimo", () => {
    expect(whatsappLink("31999999999", "iPhone 12")).toContain("https://wa.me/5531999999999");
  });

  it("usa a descrição da venda direta sem revelar o preço mínimo", () => {
    const product: Product = {
      id: "p1",
      user_id: "u1",
      name: "iPhone 12",
      platform: "vendadireta",
      old_price: 2500,
      price: 2000,
      min_price: 1800,
      link: "https://wa.me/5531999999999",
      image_url: null,
      category: "Celulares",
      cta: "iPhone 12 em ótimo estado",
      created_at: "2026-11-30T12:00:00.000Z",
    };
    const message = generateSalesMessage(product);
    expect(message).toContain("iPhone 12 em ótimo estado");
    expect(message).toContain(product.link);
    expect(message).not.toContain("1.800");
  });

  it("marca vendido com data e pausa o anúncio no histórico", () => {
    expect(saleStatusChanges("sold", "2026-11-30T12:00:00.000Z")).toEqual({
      sale_status: "sold",
      sold_at: "2026-11-30T12:00:00.000Z",
    });
  });

  it("limpa a data da venda ao voltar a vender", () => {
    expect(saleStatusChanges("active")).toEqual({ sale_status: "active", sold_at: null });
  });

  it("só permite apagar arquivos da pasta do próprio usuário", () => {
    expect(
      storagePathFromUrl(
        "https://x.supabase.co/storage/v1/object/public/product-images/u1/foto.jpg",
        "u1",
      ),
    ).toBe("u1/foto.jpg");
    expect(
      storagePathFromUrl(
        "https://x.supabase.co/storage/v1/object/public/product-images/u2/foto.jpg",
        "u1",
      ),
    ).toBeNull();
  });
});
