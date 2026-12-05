// Shared by the JS and the server parity suites: the cases of every composition and the HTML normalizer.
import { BRICKS } from "../src/map";
import { RECIPES } from "../src/recipes";
import type { blockCases } from "../../compose-gen";

export const names = Object.entries(BRICKS).filter(([, m]) => m.recipe || m.extra || m.tag || m.tagFrom).map(([n]) => n);
// controls need an accessible name in a fixture (axe: label); the composition does not invent one
const NAMED = new Set(["Input", "Range", "Textarea", "Select", "Checkbox", "Radio", "Switch", "Meter", "Progress"]);
/** children are not rendered for void elements (and Textarea: value, not children) */
export const VOID = new Set(["Input", "Checkbox", "Radio", "Switch", "Separator", "Image", "Textarea"]);
export const isLeaf = (name: string) => VOID.has(BRICKS[name].primitive) || BRICKS[name].tag === "col";

// Runtime artifacts dropped: Svelte hydration markers <!--[-->/<!>, img onload/onerror="this.__e=event"; Solid data-hk; Vue data-v-.
export const norm = (html: string) =>
  // html/template writes "+" in an attribute value as &#43; (the same DOM). ">" in text needs no escape (Svelte prints it raw, React as &gt;): same DOM; "<" and "&" stay strict
  html.replace(/&gt;/g, ">").replace(/<!--[^]*?-->/g, "").replace(/ data-hk="[^"]*"/g, "").replace(/\s*\/>/g, ">").replace(/ data-v-[a-z0-9]+(="")?/g, "").replace(/<!>/g, "").replace(/ on(load|error)="this\.__e=event"/g, "").replace(/<([a-z0-9]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*\/?>/g, (_, tag, attrs: string) => {
    const list = [...attrs.matchAll(/([^\s=>]+)(?:="([^"]*)")?/g)].map(([, k, v]) => `${k}="${k === "class" ? (v ?? "").replace(/&#43;/g, "+").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&").split(/\s+/).filter(Boolean).join(" ") : (v ?? "").replace(/&#43;/g, "+").replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&")}"`);
    return `<${tag}${list.sort().map((a) => " " + a).join("")}>`;
  });

export function cases(name: string): Record<string, string>[] {
  const m = BRICKS[name];
  const base: Record<string, string> = NAMED.has(name) ? { "aria-label": "Field" } : {};
  const out: Record<string, string>[] = [{ ...base }, { ...base, className: "mt-4", "data-testid": "x" }];
  if (m.recipe) for (const k of RECIPES[m.recipe].keys) for (const v of Object.keys(RECIPES[m.recipe].byKey[k] ?? {})) out.push({ ...base, [k]: v });
  // implied ARIA (state=error -> aria-invalid="true"): the explicit caller value alone, and over the implied one
  if (m.implies) out.push({ ...base, [m.implies.attr]: m.implies.set }, { ...base, [m.implies.key]: m.implies.value, [m.implies.attr]: "false" });
  if (m.tagFrom?.heading) out.push({ as: "1" }, { as: "3" });
  else if (m.tagFrom) out.push({ tag: m.primitive === "Text" ? "span" : name === "List" ? "ol" : "section" });
  return out;
}

/** what the implied attribute must be in a case: the explicit caller value, else the implied one on its key value, else absent */
export function impliedWant(name: string, c: Record<string, string>): string | null {
  const im = BRICKS[name].implies;
  if (!im) return null;
  return c[im.attr] ?? (c[im.key] === im.value ? im.set : null);
}

/** the aria-invalid of the first element of a (normalized) html, or null when absent */
export const ariaInvalidOf = (html: string): string | null => /^<[a-z0-9]+[^>]*?\saria-invalid="([^"]*)"/.exec(html)?.[1] ?? null;

/** Hand-written compositions (src/manual.ts): props in React spelling; `aria-label` is a prop of these (default label). */
export const ITEMS = [{ label: "Home", href: "/" }, { label: "Docs <&>", href: "/docs" }, { label: "Off", href: "/off", disabled: true }, { label: "Here", current: true }];
export const MANUAL_CASES: { name: string; props: Record<string, unknown> }[] = [
  ...["ThemeToggle", "SheetTrigger", "SheetClose"].flatMap((name) => [
    { name, props: {} },
    { name, props: { variant: "ghost", size: "sm", className: "mt-4", "aria-label": "Custom" } },
    { name, props: { variant: "contrast", size: "lg", "data-testid": "x" } },
  ]),
  { name: "SheetTrigger", props: { controls: "menu" } },
  { name: "Breadcrumb", props: {} },
  { name: "Breadcrumb", props: { items: ITEMS, className: "mt-4", "aria-label": "Trail" } },
];

type OrgCase = ReturnType<typeof blockCases>["cases"][number];

/** html/template percent-normalizes every URL attribute it prints (Go html/template processURLOnto with norm: alphanumerics and
 *  !#$&*+,/:;=?@[]%-._~ stay, any other byte is %xx): the same URL to a browser, another string. Applied to a normalized html
 *  (norm), so the html/template output compares with the React one; a no-op on html/template's own output. */
const GO_URL_KEEP = /[A-Za-z0-9!#$&*+,/:;=?@[\]%\-._~]/;
const GO_URL_ATTRS = new Set(["action", "archive", "background", "cite", "classid", "codebase", "data", "formaction", "href", "icon", "longdesc", "manifest", "poster", "profile", "src", "usemap", "xmlns"]);
export function goUrlAttr(name: string): boolean {
  let n = name.toLowerCase();
  if (n.startsWith("data-")) n = n.slice(5);
  else if (n.includes(":")) { if (n.startsWith("xmlns:")) return true; n = n.slice(n.indexOf(":") + 1); }
  if (n === "srcset" || n === "style" || n.startsWith("on")) return false;
  return GO_URL_ATTRS.has(n) || n.includes("src") || n.includes("uri") || n.includes("url");
}
export function goNormalizeUrl(v: string): string {
  let out = "";
  const bytes = new TextEncoder().encode(v);
  const hex = (b: number | undefined) => b !== undefined && /[0-9a-fA-F]/.test(String.fromCharCode(b));
  bytes.forEach((b, i) => {
    const ch = String.fromCharCode(b);
    // Go keeps a valid escape "%xx" (and encodes any other "%" as %25), url.go processURLOnto
    const keep = b === 0x25 ? i + 2 < bytes.length && hex(bytes[i + 1]) && hex(bytes[i + 2]) : b < 0x80 && GO_URL_KEEP.test(ch);
    out += keep ? ch : `%${b.toString(16).padStart(2, "0")}`;
  });
  return out;
}
const unescapeAttr = (v: string) =>
  v.replace(/&quot;/g, '"').replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const goUrlNormalized = (html: string): string =>
  html.replace(/ ([^\s=>"]+)="([^"]*)"/g, (m, k: string, v: string) => (goUrlAttr(k) ? ` ${k}="${goNormalizeUrl(unescapeAttr(v)).replace(/&/g, "&amp;")}"` : m));
