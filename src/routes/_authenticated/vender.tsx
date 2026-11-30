import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  IconCheck as Check,
  IconCircleCheck as CircleCheck,
  IconCopy as Copy,
  IconEye as Eye,
  IconLoader2 as Loader2,
  IconMapPin as MapPin,
  IconPencil as Pencil,
  IconPhoto as Photo,
  IconPlayerPause as PlayerPause,
  IconPlayerPlay as PlayerPlay,
  IconPlus as Plus,
  IconSparkles as Sparkles,
  IconTag as Tag,
  IconTrash as Trash2,
  IconX as X,
} from "@tabler/icons-react";
import { supabase } from "@/integrations/supabase/client";
import { useProducts } from "@/hooks/use-vendabot";
import { brl, generateSalesMessage, type Product } from "@/lib/vendabot";
import {
  asCondition,
  asSaleStatus,
  buildListingText,
  CONDITIONS,
  normalizePhone,
  parseMoney,
  SALE_STATUS_LABEL,
  saleStatusChanges,
  storagePathFromUrl,
  suggestPrices,
  validateSaleInput,
  whatsappLink,
  type Condition,
  type SaleStatus,
} from "@/lib/venda-direta";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const MAX_PHOTOS = 6;
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const CATEGORIAS = [
  "Celulares",
  "Eletrônicos",
  "Informática",
  "Casa e móveis",
  "Moda",
  "Veículos e peças",
  "Esportes",
  "Infantil",
  "Outros",
];

type SaleFilter = "all" | SaleStatus;
type PhotoItem = { id: string; url: string; file?: File };
type SaleForm = {
  name: string;
  category: string;
  condition: Condition;
  reference: string;
  max: string;
  mid: string;
  min: string;
  details: string;
  city: string;
  phone: string;
  description: string;
};

const emptyForm: SaleForm = {
  name: "",
  category: "Celulares",
  condition: "usado",
  reference: "",
  max: "",
  mid: "",
  min: "",
  details: "",
  city: "",
  phone: "",
  description: "",
};

export const Route = createFileRoute("/_authenticated/vender")({
  validateSearch: (search: Record<string, unknown>): { status: SaleFilter } => ({
    status:
      search["status"] === "active" || search["status"] === "paused" || search["status"] === "sold"
        ? search["status"]
        : "all",
  }),
  head: () => ({
    meta: [
      { title: "Vender produto — VendaBot" },
      {
        name: "description",
        content:
          "Cadastre produtos próprios, organize fotos e gerencie seus anúncios automáticos de venda.",
      },
      { property: "og:title", content: "Vender produto — VendaBot" },
      {
        property: "og:description",
        content: "Crie e gerencie anúncios dos seus produtos para venda direta no WhatsApp.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VenderPage,
});

function statusClass(status: SaleStatus) {
  if (status === "active") return "border-primary/20 bg-primary/10 text-primary";
  if (status === "sold") return "border-ai/20 bg-ai/10 text-ai";
  return "border-border bg-secondary text-secondary-foreground";
}

function VenderPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { status: filter } = Route.useSearch();
  const { data: products, isLoading, error, refetch } = useProducts();
  const [form, setForm] = useState<SaleForm>({ ...emptyForm });
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [originalPhotoUrls, setOriginalPhotoUrls] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveStep, setSaveStep] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);

  const directProducts = useMemo(
    () => (products ?? []).filter((product) => product.platform === "vendadireta"),
    [products],
  );
  const visibleProducts = useMemo(
    () =>
      filter === "all"
        ? directProducts
        : directProducts.filter((product) => asSaleStatus(product.sale_status) === filter),
    [directProducts, filter],
  );
  const prices = useMemo(
    () => ({ max: parseMoney(form.max), mid: parseMoney(form.mid), min: parseMoney(form.min) }),
    [form.max, form.mid, form.min],
  );

  function setField<K extends keyof SaleForm>(key: K, value: SaleForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function revokeLocalPhotos(items: PhotoItem[]) {
    for (const photo of items) {
      if (photo.file) URL.revokeObjectURL(photo.url);
    }
  }

  function resetForm() {
    revokeLocalPhotos(photos);
    setForm({ ...emptyForm });
    setPhotos([]);
    setOriginalPhotoUrls([]);
    setEditingId(null);
  }

  function openNew() {
    resetForm();
    setFormOpen(true);
  }

  function closeForm() {
    resetForm();
    setFormOpen(false);
  }

  function startEdit(product: Product) {
    revokeLocalPhotos(photos);
    const urls = Array.from(
      new Set([...(product.image_urls ?? []), ...(product.image_url ? [product.image_url] : [])]),
    );
    setEditingId(product.id);
    setForm({
      name: product.name,
      category: product.category ?? "Outros",
      condition: asCondition(product.product_condition),
      reference: "",
      max: String(product.old_price ?? ""),
      mid: String(product.price ?? ""),
      min: product.min_price == null ? "" : String(product.min_price),
      details: product.sale_details ?? "",
      city: product.sale_city ?? "",
      phone: product.contact_phone ?? "",
      description: product.cta ?? "",
    });
    setPhotos(urls.map((url) => ({ id: url, url })));
    setOriginalPhotoUrls(urls);
    setFormOpen(true);
    requestAnimationFrame(() => {
      document.getElementById("venda-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function applySuggestion() {
    const suggestion = suggestPrices(parseMoney(form.reference), form.condition);
    if (!suggestion) {
      toast.error("Informe quanto custa um igual novo ou na loja.");
      return;
    }
    setForm((current) => ({
      ...current,
      max: String(suggestion.max),
      mid: String(suggestion.mid),
      min: String(suggestion.min),
    }));
    toast.success("Preços sugeridos! Ajuste se quiser.");
  }

  function generateText() {
    if (!form.name.trim()) {
      toast.error("Coloque o nome do produto primeiro.");
      return;
    }
    setField(
      "description",
      buildListingText({
        name: form.name,
        condition: form.condition,
        category: form.category,
        details: form.details,
        city: form.city,
        prices,
      }),
    );
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      toast.error(`Máximo de ${MAX_PHOTOS} fotos.`);
      return;
    }
    if (files.length > room)
      toast.warning(`Só cabem mais ${room} foto(s); as demais foram ignoradas.`);

    const accepted: PhotoItem[] = [];
    for (const file of files.slice(0, room)) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        toast.error(`${file.name}: use uma imagem JPG, PNG ou WebP.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${file.name}: a foto deve ter no máximo 8 MB.`);
        continue;
      }
      accepted.push({ id: crypto.randomUUID(), url: URL.createObjectURL(file), file });
    }
    setPhotos((current) => [...current, ...accepted]);
  }

  function removePhoto(id: string) {
    const target = photos.find((photo) => photo.id === id);
    if (target?.file) URL.revokeObjectURL(target.url);
    setPhotos((current) => current.filter((photo) => photo.id !== id));
  }

  function makeCover(id: string) {
    setPhotos((current) => {
      const target = current.find((photo) => photo.id === id);
      return target ? [target, ...current.filter((photo) => photo.id !== id)] : current;
    });
  }

  async function removeStoragePhotos(urls: string[], userId: string) {
    const paths = urls
      .map((url) => storagePathFromUrl(url, userId))
      .filter((path): path is string => Boolean(path));
    if (!paths.length) return false;
    const { error: storageError } = await supabase.storage.from("product-images").remove(paths);
    return Boolean(storageError);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const validationError = validateSaleInput({
      name: form.name,
      max: prices.max,
      mid: prices.mid,
      min: prices.min,
      phone: form.phone,
    });
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);
    const uploadedPaths: string[] = [];
    try {
      const { data: authData } = await supabase.auth.getUser();
      const user = authData.user;
      if (!user) throw new Error("Sessão expirada. Faça login de novo.");

      const hasNewPhotos = photos.some((photo) => photo.file);
      if (hasNewPhotos) setSaveStep("Enviando fotos...");
      const finalUrls: string[] = [];
      for (const photo of photos) {
        if (!photo.file) {
          finalUrls.push(photo.url);
          continue;
        }
        const extension =
          photo.file.type === "image/png"
            ? "png"
            : photo.file.type === "image/webp"
              ? "webp"
              : "jpg";
        const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("product-images")
          .upload(path, photo.file, { contentType: photo.file.type, upsert: false });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        finalUrls.push(supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
      }

      setSaveStep("Salvando anúncio...");
      const digits = normalizePhone(form.phone);
      const text =
        form.description.trim() ||
        buildListingText({
          name: form.name,
          condition: form.condition,
          category: form.category,
          details: form.details,
          city: form.city,
          prices,
        });
      const payload = {
        name: form.name.trim(),
        platform: "vendadireta",
        old_price: prices.max,
        price: prices.mid,
        min_price: prices.min,
        link: whatsappLink(digits, form.name.trim()),
        image_url: finalUrls[0] ?? null,
        image_urls: finalUrls,
        category: form.category,
        cta: text,
        source: "manual",
        product_condition: form.condition,
        sale_details: form.details.trim() || null,
        sale_city: form.city.trim() || null,
        contact_phone: digits,
      };

      if (editingId) {
        const { error: updateError } = await supabase
          .from("products")
          .update(payload)
          .eq("id", editingId)
          .select("id")
          .single();
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from("products").insert({
          ...payload,
          user_id: user.id,
          sale_status: "active",
        });
        if (insertError) throw insertError;
      }

      const removedUrls = originalPhotoUrls.filter((url) => !finalUrls.includes(url));
      const storageWarning = await removeStoragePhotos(removedUrls, user.id);
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(
        editingId ? "Anúncio atualizado!" : "Produto cadastrado e ativo para os próximos horários!",
      );
      if (storageWarning)
        toast.warning(
          "O anúncio foi salvo, mas uma foto antiga não pôde ser apagada do armazenamento.",
        );
      resetForm();
      setFormOpen(false);
    } catch (caught) {
      if (uploadedPaths.length) await supabase.storage.from("product-images").remove(uploadedPaths);
      toast.error(caught instanceof Error ? caught.message : "Não foi possível salvar o anúncio.");
    } finally {
      setSaving(false);
      setSaveStep("");
    }
  }

  async function updateStatus(product: Product, status: SaleStatus) {
    setBusyId(product.id);
    try {
      const { error: updateError } = await supabase
        .from("products")
        .update(saleStatusChanges(status))
        .eq("id", product.id)
        .select("id")
        .single();
      if (updateError) throw updateError;
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(
        status === "sold"
          ? "Venda registrada! O anúncio foi pausado e ficou no histórico."
          : status === "paused"
            ? "Anúncio pausado."
            : "Anúncio reativado para os próximos horários.",
      );
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Não foi possível atualizar o anúncio.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyId(target.id);
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) throw new Error("Sessão expirada. Faça login de novo.");
      const { error: deleteError } = await supabase.from("products").delete().eq("id", target.id);
      if (deleteError) throw deleteError;
      const urls = Array.from(
        new Set([...(target.image_urls ?? []), ...(target.image_url ? [target.image_url] : [])]),
      );
      const storageWarning = await removeStoragePhotos(urls, authData.user.id);
      if (editingId === target.id) closeForm();
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success("Anúncio excluído.");
      if (storageWarning)
        toast.warning(
          "O anúncio foi excluído, mas alguma foto não pôde ser apagada do armazenamento.",
        );
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Não foi possível excluir o anúncio.");
    } finally {
      setBusyId(null);
    }
  }

  async function copyPreview() {
    if (!previewProduct) return;
    try {
      await navigator.clipboard.writeText(generateSalesMessage(previewProduct));
      toast.success("Texto do anúncio copiado!");
    } catch {
      toast.error("Não foi possível copiar automaticamente. Selecione o texto e copie.");
    }
  }

  const previewText = previewProduct ? generateSalesMessage(previewProduct) : "";

  return (
    <div className="space-y-6 pwa:space-y-4!">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl pwa:text-xl!">Vender produto</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Cadastre o que você quer vender e o VendaBot divulga nos grupos e horários configurados.
            Os compradores falam direto com você.
          </p>
        </div>
        <Button onClick={openNew} className="shrink-0 gap-2 pwa:h-12!">
          <Plus className="h-4 w-4" /> Novo anúncio
        </Button>
      </header>

      {formOpen && (
        <section id="venda-form" className="scroll-mt-24 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-5">
            <div>
              <h2 className="font-semibold">{editingId ? "Editar anúncio" : "Novo anúncio"}</h2>
              <p className="text-xs text-muted-foreground">
                Preencha os dados como faria em um marketplace.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={closeForm}
              aria-label="Fechar formulário"
            >
              <X className="h-5 w-5" />
            </Button>
          </div>

          <form
            onSubmit={save}
            className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_340px]"
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="v-name">O que você está vendendo?</Label>
                <Input
                  id="v-name"
                  value={form.name}
                  onChange={(event) => setField("name", event.target.value)}
                  placeholder="Ex.: iPhone 12 128GB preto"
                  maxLength={120}
                  required
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="v-cat">Categoria</Label>
                  <select
                    id="v-cat"
                    value={form.category}
                    onChange={(event) => setField("category", event.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm pwa:h-12!"
                  >
                    {CATEGORIAS.map((category) => (
                      <option key={category}>{category}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label>Estado do produto</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {CONDITIONS.map((condition) => (
                      <button
                        type="button"
                        key={condition.value}
                        onClick={() => setField("condition", condition.value)}
                        aria-pressed={form.condition === condition.value}
                        className={`h-10 rounded-md border text-xs font-medium pwa:h-12! ${
                          form.condition === condition.value
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border text-muted-foreground"
                        }`}
                      >
                        {condition.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Tag className="h-4 w-4 text-primary" /> Preço inteligente
                </p>
                <p className="text-xs text-muted-foreground">
                  Informe o preço de um igual novo na loja para receber uma sugestão pelo estado do
                  seu produto.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    aria-label="Preço na loja"
                    inputMode="decimal"
                    value={form.reference}
                    onChange={(event) => setField("reference", event.target.value)}
                    placeholder="Preço na loja, ex.: 3500"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={applySuggestion}
                    className="shrink-0 pwa:h-12!"
                  >
                    <Sparkles className="h-4 w-4" /> Sugerir preços
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="v-max" className="text-xs">
                      Máximo
                    </Label>
                    <Input
                      id="v-max"
                      inputMode="decimal"
                      value={form.max}
                      onChange={(event) => setField("max", event.target.value)}
                      placeholder="0,00"
                      required
                    />
                    <p className="text-[10px] leading-tight text-muted-foreground">
                      Aparece como preço “de”.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="v-mid" className="text-xs">
                      Médio
                    </Label>
                    <Input
                      id="v-mid"
                      inputMode="decimal"
                      value={form.mid}
                      onChange={(event) => setField("mid", event.target.value)}
                      placeholder="0,00"
                      required
                    />
                    <p className="text-[10px] leading-tight text-muted-foreground">
                      Preço principal do anúncio.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="v-min" className="text-xs">
                      Mínimo
                    </Label>
                    <Input
                      id="v-min"
                      inputMode="decimal"
                      value={form.min}
                      onChange={(event) => setField("min", event.target.value)}
                      placeholder="0,00"
                      required
                    />
                    <p className="text-[10px] leading-tight text-muted-foreground">
                      Privado: seu limite de negociação.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="v-city">Cidade / bairro</Label>
                  <Input
                    id="v-city"
                    value={form.city}
                    onChange={(event) => setField("city", event.target.value)}
                    placeholder="Ex.: Belo Horizonte - Centro"
                    maxLength={120}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="v-phone">Seu WhatsApp para contato</Label>
                  <Input
                    id="v-phone"
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={(event) => setField("phone", event.target.value)}
                    placeholder="(31) 99999-9999"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="v-details">Detalhes (um por linha)</Label>
                <Textarea
                  id="v-details"
                  rows={3}
                  value={form.details}
                  onChange={(event) => setField("details", event.target.value)}
                  placeholder={"Bateria 89%\nCom caixa e carregador\nSem marcas de uso"}
                  maxLength={1500}
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Label htmlFor="v-desc">Descrição do anúncio</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={generateText}
                    className="pwa:h-11!"
                  >
                    <Sparkles className="h-4 w-4" /> Gerar descrição
                  </Button>
                </div>
                <Textarea
                  id="v-desc"
                  rows={8}
                  value={form.description}
                  onChange={(event) => setField("description", event.target.value)}
                  placeholder="Toque em “Gerar descrição” ou escreva o anúncio do seu jeito."
                  maxLength={4000}
                />
                <p className="text-xs text-muted-foreground">
                  O preço mínimo nunca entra no texto público.
                </p>
              </div>
            </div>

            <aside className="space-y-4">
              <div className="rounded-xl border border-border bg-background/40 p-4">
                <Label>
                  Fotos do produto ({photos.length}/{MAX_PHOTOS})
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Recomendado: 4 a 6 fotos de até 8 MB. Mostre frente, verso, detalhes e defeitos. A
                  primeira é a capa.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {photos.map((photo, index) => (
                    <div
                      key={photo.id}
                      className="relative aspect-square overflow-hidden rounded-lg border border-border"
                    >
                      <img
                        src={photo.url}
                        alt={`Foto ${index + 1} do produto`}
                        className="h-full w-full object-cover"
                      />
                      {index === 0 && (
                        <span className="absolute left-1 top-1 rounded bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                          Capa
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Remover foto ${index + 1}`}
                        onClick={() => removePhoto(photo.id)}
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-background/90"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      {index > 0 && (
                        <button
                          type="button"
                          onClick={() => makeCover(photo.id)}
                          className="absolute inset-x-1 bottom-1 rounded bg-background/90 py-1 text-[10px] font-medium"
                        >
                          Tornar capa
                        </button>
                      )}
                    </div>
                  ))}
                  {photos.length < MAX_PHOTOS && (
                    <label className="flex aspect-square cursor-pointer items-center justify-center rounded-lg border border-dashed border-border bg-secondary/40">
                      <span className="flex flex-col items-center gap-1 text-center text-[11px] text-muted-foreground">
                        <Photo className="h-5 w-5" /> Adicionar
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="hidden"
                        onChange={onFile}
                        disabled={saving}
                      />
                    </label>
                  )}
                </div>
                {prices.mid > 0 && (
                  <div className="mt-4 border-t border-border pt-3 text-sm">
                    {prices.max > prices.mid && (
                      <p className="text-xs text-muted-foreground line-through">
                        {brl(prices.max)}
                      </p>
                    )}
                    <p className="text-lg font-bold text-primary">{brl(prices.mid)}</p>
                    {prices.min > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Seu limite privado: {brl(prices.min)}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <Button type="submit" className="h-12 w-full" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? saveStep : editingId ? "Salvar alterações" : "Cadastrar e ativar anúncio"}
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                O anúncio usa seus{" "}
                <Link to="/horarios" className="text-primary underline">
                  Horários
                </Link>{" "}
                e{" "}
                <Link to="/grupos" className="text-primary underline">
                  Grupos
                </Link>
                . Configure-os para começar a divulgar.
              </p>
            </aside>
          </form>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Meus anúncios</h2>
            <p className="text-xs text-muted-foreground">
              Edite, pause ou registre a venda sem perder o histórico.
            </p>
          </div>
          <Tabs
            value={filter}
            onValueChange={(value) =>
              void navigate({
                to: "/vender",
                search: { status: value as SaleFilter },
                replace: true,
              })
            }
          >
            <TabsList className="grid h-auto w-full grid-cols-4 sm:w-auto">
              <TabsTrigger value="all" className="px-2 py-2 text-xs">
                Todos ({directProducts.length})
              </TabsTrigger>
              <TabsTrigger value="active" className="px-2 py-2 text-xs">
                Ativos (
                {directProducts.filter((p) => asSaleStatus(p.sale_status) === "active").length})
              </TabsTrigger>
              <TabsTrigger value="paused" className="px-2 py-2 text-xs">
                Pausados (
                {directProducts.filter((p) => asSaleStatus(p.sale_status) === "paused").length})
              </TabsTrigger>
              <TabsTrigger value="sold" className="px-2 py-2 text-xs">
                Vendidos (
                {directProducts.filter((p) => asSaleStatus(p.sale_status) === "sold").length})
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando seus anúncios...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-5"
          >
            <p className="text-sm">Não foi possível carregar seus anúncios.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
            <Photo className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 font-medium">
              {directProducts.length
                ? "Nenhum anúncio nesta situação."
                : "Você ainda não cadastrou nada para vender."}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {directProducts.length
                ? "Escolha outro filtro acima."
                : "Toque em “Novo anúncio” para criar o primeiro."}
            </p>
          </div>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {visibleProducts.map((product) => {
              const status = asSaleStatus(product.sale_status);
              const busy = busyId === product.id;
              const gallery = Array.from(
                new Set([
                  ...(product.image_urls ?? []),
                  ...(product.image_url ? [product.image_url] : []),
                ]),
              );
              return (
                <li
                  key={product.id}
                  className="overflow-hidden rounded-xl border border-border bg-card"
                >
                  <div className="flex gap-4 p-4">
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        className="h-24 w-24 shrink-0 rounded-lg border border-border object-cover sm:h-28 sm:w-28"
                      />
                    ) : (
                      <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-secondary/40 sm:h-28 sm:w-28">
                        <Photo className="h-7 w-7 text-muted-foreground" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={statusClass(status)}>
                          {SALE_STATUS_LABEL[status]}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {gallery.length} foto(s)
                        </span>
                      </div>
                      <h3 className="mt-2 line-clamp-2 font-semibold">{product.name}</h3>
                      <p className="mt-1 text-lg font-bold text-primary">
                        {brl(Number(product.price))}
                      </p>
                      {Number(product.old_price) > Number(product.price) && (
                        <p className="text-xs text-muted-foreground line-through">
                          {brl(Number(product.old_price))}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{product.category}</span>
                        {product.sale_city && (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {product.sale_city}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-border bg-background/30 p-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setPreviewProduct(product)}
                      disabled={busy}
                    >
                      <Eye className="h-4 w-4" /> Ver anúncio
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => startEdit(product)}
                      disabled={busy}
                    >
                      <Pencil className="h-4 w-4" /> Editar
                    </Button>
                    {status !== "sold" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void updateStatus(product, status === "active" ? "paused" : "active")
                        }
                        disabled={busy}
                      >
                        {busy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : status === "active" ? (
                          <PlayerPause className="h-4 w-4" />
                        ) : (
                          <PlayerPlay className="h-4 w-4" />
                        )}
                        {status === "active" ? "Pausar" : "Retomar"}
                      </Button>
                    )}
                    {status !== "sold" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void updateStatus(product, "sold")}
                        disabled={busy}
                      >
                        <CircleCheck className="h-4 w-4 text-primary" /> Marcar vendido
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void updateStatus(product, "active")}
                        disabled={busy}
                      >
                        <PlayerPlay className="h-4 w-4" /> Voltar a vender
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget(product)}
                      disabled={busy}
                      className="text-destructive"
                    >
                      <Trash2 className="h-4 w-4" /> Excluir
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog
        open={Boolean(previewProduct)}
        onOpenChange={(open) => !open && setPreviewProduct(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Prévia do anúncio</DialogTitle>
            <DialogDescription>
              Assim fica o texto com o contato do comprador. Você pode copiar e compartilhar.
            </DialogDescription>
          </DialogHeader>
          {previewProduct && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {(previewProduct.image_urls?.length
                  ? previewProduct.image_urls
                  : previewProduct.image_url
                    ? [previewProduct.image_url]
                    : []
                ).map((url, index) => (
                  <img
                    key={url}
                    src={url}
                    alt={`${previewProduct.name} — foto ${index + 1}`}
                    className="aspect-square w-full rounded-lg border border-border object-cover"
                  />
                ))}
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-border bg-secondary/40 p-4 font-sans text-sm leading-relaxed">
                {previewText}
              </pre>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => void copyPreview()}>
              <Copy className="h-4 w-4" /> Copiar texto
            </Button>
            {previewProduct && (
              <a
                href={previewProduct.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                <Check className="mr-2 h-4 w-4" /> Testar contato
              </a>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este anúncio?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.name}” e suas fotos serão apagados definitivamente. Se o produto foi
              vendido, prefira marcar como vendido para manter o histórico.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(busyId)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              disabled={Boolean(busyId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busyId ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}{" "}
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
