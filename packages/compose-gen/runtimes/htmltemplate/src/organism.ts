// Go html/template output of the organisms (blocks, components, parts, patterns): one .go file each in the `blocks` package.
// An organism is a Go function returning its markup (template.HTML, error): the view is written through the writer of
// orgutils/html.go (W), calling the kit-compose compositions (compose.<Part>) and the installed primitives (ui.<Part>) with
// their children as template.HTML. Values are dynamic (`any`, the JSON shapes) and read with the helpers of utils/dyn.go, the
// same as the templ output (packages/compose-gen/runtimes/templ/src/organism.ts, whose value printer this file reuses).
// No template.HTML conversion is generated here: only orgutils (W, Raw, TextHTML) builds trusted markup.
import type { OrganismSpec, ViewNode, SlotFill } from "../../../screens/src/index";
import { fileName } from "../../../screens/src/index";
import { BANNER, commentText, usedPart, sinkCall, type GeneratedFile, type PartRef } from "../../core/src/index";
import { constVar, cond, field, goValue, lit, local, pad, printGo, refHeads, withScope, type Ctx, type OrgDeps } from "../../templ/src/organism";

/** struct fields aligned as gofmt aligns them (name, type, tag columns of consecutive fields) */
export function alignFields(fields: Array<[string, string, string?]>): string[] {
  const n = Math.max(0, ...fields.map(([a]) => a.length)), t = Math.max(0, ...fields.filter((f) => f[2]).map(([, b]) => b.length));
  return fields.map(([a, b, tag]) => (tag ? `\t${a.padEnd(n)} ${b.padEnd(t)} ${tag}` : `\t${a.padEnd(n)} ${b}`).trimEnd());
}

function composeUse(n: Extract<ViewNode, { use: string }>, ref: PartRef, c: Ctx): string[] {
  const t = c.deps.compose!(n.use);
  type Def = { name: string; type: string; cva?: boolean; attr?: string; wire?: string };
  const outer: string[] = [], inner: string[] = [], attrs: string[] = [];
  for (const [k, v] of Object.entries(n.props ?? {})) {
    if (k === "Class" && v === "") continue;
    const d = (ref.part.props as unknown as Def[]).find((p) => p.name === k);
    if (!d) throw new Error(`${c.org.name}: ${n.use} has no prop ${k}`);
    if (d.attr) { attrs.push(`${lit(d.attr)}, ${printGo(v, c)}`); continue; }
    const type = n.use === "LucideIcon" && k === "Size" ? "int" : d.wire ?? d.type;
    (t.embed && (d.cva || k === "As") ? outer : inner).push(`${k}: ${type === "*string" ? `uiutils.SP(${printGo(v, c)})` : (type === "string" && sinkCall("go", k, v, printGo(v, c))) || goValue(type, v, c)}`);
  }
  for (const [k, v] of Object.entries(n.attrs ?? {})) attrs.push(`${lit(k)}, ${printGo(v, c)}`);
  if (attrs.length) inner.push(`Attrs: uiutils.Attrs(${attrs.join(", ")})`);
  c.paths.set(t.pkg, t.path);
  if (t.embed) c.paths.set(t.embed.pkg, t.embed.path);
  const call = (children?: string): string => {
    const own = children ? [...inner, `Children: ${children}`] : inner;
    const fields = t.embed ? [...outer, `${t.embed.type}: ${t.embed.pkg}.${t.embed.type}{${own.join(", ")}}`] : own;
    return `${t.pkg}.${t.fn}(${t.pkg}.${t.fn}Props{${fields.join(", ")}})`;
  };
  const kids = n.children ?? [];
  if (!kids.length) return [`w.Add(${call()})`];
  return childBlock(walk(kids, c), call("w.Markup()"));
}

/** the children of a call written by a child writer, then the call with them */
const childBlock = (body: string[], call: string): string[] => ["{", "\tw := w.Child()", ...pad(body), `\tw.Close(${call})`, "}"];

function walk(nodes: ViewNode[], c: Ctx): string[] {
  return nodes.flatMap((n) => node(n, c));
}

function node(n: ViewNode, c: Ctx): string[] {
  if ("use" in n) {
    const ref = usedPart(c.org.name, c.deps.parts, n); // attribute names and literal URLs checked (core/src/sinks.ts)
    if (!c.deps.compose) throw new Error(`${c.org.name}: the html/template organisms call compositions (compose mode)`);
    return composeUse(n, ref, c);
  }
  // html: TrustedHtml (the one child of a primitive), raw through uiutils.Html, which escapes any other value
  if ("text" in n || "html" in n) return "text" in n ? [`w.Text(uiutils.Text(${printGo(n.text, c)}))`] : [`w.Raw(uiutils.Html(${printGo(n.html, c)}))`];
  if ("when" in n) {
    const out: string[] = [];
    let at: ViewNode | undefined = n;
    let first = true;
    while (at && "when" in at) {
      out.push(`${first ? "" : "} else "}if ${cond(at.when, c)} {`, ...pad(walk(at.then, c)));
      first = false;
      const other: ViewNode[] = at.else ?? [];
      if (other.length === 1 && "when" in other[0]!) at = other[0];
      else { if (other.length) out.push("} else {", ...pad(walk(other, c))); at = undefined; }
    }
    out.push("}");
    return out;
  }
  if ("each" in n) {
    const used = refHeads(n.do);
    const as = used.has(n.as) ? local(n.as) : "_";
    const idx = n.index && used.has(n.index) ? local(n.index) : "_";
    const names: Array<[string, string]> = [[n.as, local(n.as)], ...(n.index ? [[n.index, `float64(${local(n.index)})`] as [string, string]] : [])];
    const body = withScope(c, names, () => walk(n.do, c));
    const head = as === "_" && idx === "_" ? "for range" : as === "_" ? `for ${idx} := range` : `for ${idx}, ${as} := range`;
    return [`${head} uiutils.L(${printGo(n.each, c)}) {`, ...pad(body), "}"];
  }
  if ("slot" in n) {
    if (n.slot === "children") {
      if (c.inFill) throw new Error(`${c.org.name}: children rendered inside a slot fill`);
      return ["w.Put(p.Children)"];
    }
    const decl = c.org.slots.find((s) => s.name === n.slot);
    if (!decl) throw new Error(`${c.org.name}: unknown slot ${n.slot}`);
    const args = (n.args ?? []).map((a) => printGo(a, c));
    return [`if p.${field(n.slot)} != nil {`, `\tw.Add(p.${field(n.slot)}(${decl.args.length ? args.join(", ") : ""}))`, "}"];
  }
  if ("organism" in n) {
    const other = c.deps.organisms[n.organism];
    if (!other) throw new Error(`${c.org.name}: unknown organism ${n.organism}`);
    const fields: string[] = [];
    for (const [k, v] of Object.entries(n.props ?? {})) fields.push(`${field(k)}: ${k === "className" ? `uiutils.Cnv(${printGo(v, c)})` : printGo(v, c)}`);
    let children: string[] | null = null;
    for (const [name, sl] of Object.entries(n.slots ?? {})) {
      if (sl.forward !== undefined) {
        if (name === "children") {
          if (sl.forward === "children") fields.push("Children: p.Children");
          else children = [`if p.${field(sl.forward)} != nil {`, `\tw.Add(p.${field(sl.forward)}())`, "}"];
        } else fields.push(`${field(name)}: p.${field(sl.forward)}`);
        continue;
      }
      if (name === "children") { children = walk(sl.do, c); continue; }
      const decl = other.slots.find((s) => s.name === name);
      if (!decl) throw new Error(`${c.org.name}: ${n.organism} has no slot ${name}`);
      fields.push(`${field(name)}: ${fill(sl, decl.args.length, c)}`);
    }
    const call = (extra: string[]) => `${n.organism}(${n.organism}Props{${[...fields, ...extra].join(", ")}})`;
    if (children === null) return [`w.Add(${call([])})`];
    return childBlock(children, call(["Children: w.Markup()"]));
  }
  return [];
}

/** a slot fill as its own Go function: it takes the names it reads from the scope and returns the Slot, which reads the slot
 *  arguments it uses */
function fill(sl: SlotFill, arity: number, c: Ctx): string {
  const used = refHeads(sl.do);
  const captured = [...c.scope.entries()].filter(([k]) => used.has(k) && !sl.args.includes(k));
  const name = `${c.org.name.charAt(0).toLowerCase()}${c.org.name.slice(1)}Fill${c.fills.length + 1}`;
  c.fills.push("");
  const at = c.fills.length - 1;
  const params = [`p ${c.org.name}Props`, ...captured.map(([k]) => `${local(k)} any`)];
  const prevFill = c.inFill;
  c.inFill = true;
  const body = withScope(c, [...captured.map(([k]) => [k, local(k)] as [string, string]), ...sl.args.map((a) => [a, local(a)] as [string, string])], () => walk(sl.do, c));
  c.inFill = prevFill;
  const reads = sl.args.map((a, i) => [a, i] as const).filter(([a]) => used.has(a)).map(([a, i]) => `\t\t${local(a)} := uiutils.Nth(args, ${i})`);
  c.fills[at] = [`func ${name}(${params.join(", ")}) uiutils.Slot {`, `\treturn func(${arity && reads.length ? "args " : ""}...any) (template.HTML, error) {`, "\t\tw := uiutils.NewW()", ...reads, ...pad(pad(body)), "\t\treturn w.Done()", "\t}", "}"].join("\n");
  return `${name}(${["p", ...captured.map(([, code]) => code)].join(", ")})`;
}

export function emitHtmlTemplateOrganism(org: OrganismSpec, deps: OrgDeps): { file: GeneratedFile; recipes: Set<string>; presets: Set<string> } {
  const c: Ctx = { org, deps, scope: new Map(), imports: new Set(), paths: new Map(), fills: [], recipes: new Set(), presets: new Set(), inFill: false };
  const used = refHeads([org.view, org.derived ?? []]);
  const top: string[] = [];
  for (const p of org.props) {
    if (!used.has(p.name)) continue;
    top.push(`${local(p.name)} := ${p.default !== undefined ? `uiutils.Def(p.${field(p.name)}, ${printGo(p.default, c)})` : `p.${field(p.name)}`}`);
    c.scope.set(p.name, local(p.name));
  }
  // a slot read as a value is whether it was given (`when: actions`)
  for (const sl of org.slots) if (used.has(sl.name)) c.scope.set(sl.name, `(p.${field(sl.name)} != nil)`);
  for (const d of org.derived ?? []) {
    if (!used.has(d.name)) continue;
    top.push(`${local(d.name)} := any(${printGo(d.value, c)})`);
    c.scope.set(d.name, local(d.name));
  }
  const body = walk(org.view, c);
  const structFields = alignFields([
    ...org.props.map((p): [string, string, string] => [field(p.name), "any", `\`json:"${p.name}"\``]),
    ...(org.className ? [["Class", "string", "`json:\"className\"`"] as [string, string, string]] : []),
    ...org.slots.map((s): [string, string, string] => [field(s.name), "uiutils.Slot", "`json:\"-\"`"]),
    ["Children", "template.HTML", "`json:\"-\"`"],
  ]);
  const consts = Object.entries(org.consts ?? {}).map(([name, table]) =>
    `var ${constVar(org, name)} = map[string]any{${Object.entries(table).map(([k, v]) => `${lit(k)}: ${lit(v)}`).join(", ")}}`);
  c.paths.set("uiutils", deps.utilsPath ?? `${deps.goModule}/utils`);
  // sorted by path, as gofmt sorts an import group
  const imports = [...c.paths].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([pkg, path]) => (path.endsWith(`/${pkg}`) ? `\t"${path}"` : `\t${pkg} "${path}"`));
  const docs = commentText(org.docs, true).split("\n").map((l) => `// ${l}`.trimEnd());
  const contents = [
    `// ${BANNER}`,
    ``,
    `package blocks`,
    ``,
    `import (`,
    `\t"html/template"`,
    ``,
    ...imports,
    `)`,
    ``,
    `// ${org.name}Props are the props of ${org.name}; the values are the JSON shapes of the TypeScript props.`,
    `type ${org.name}Props struct {`,
    ...structFields,
    `}`,
    ...(consts.length ? ["", ...consts] : []),
    ``,
    ...docs,
    `func ${org.name}(p ${org.name}Props) (template.HTML, error) {`,
    `\tw := uiutils.NewW()`,
    ...pad([...top, ...body]),
    `\treturn w.Done()`,
    `}`,
    ...c.fills.flatMap((f) => ["", f]),
    ``,
  ].join("\n");
  return { file: { path: `blocks/${fileName(org.name)}.go`, contents }, recipes: c.recipes, presets: c.presets };
}
