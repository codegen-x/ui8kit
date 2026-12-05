// Renders organism cases on every runtime, for the parity, fuzz and generator-safety suites: React (the reference), Svelte, Vue
// and Solid in process (the SSR loaders of ssr.ts), Jinja2, MiniJinja, Twig, Latte, templ and Go html/template by their real engines (test/server
// harnesses, a scratch cargo workspace for MiniJinja, a scratch Go module for templ). `overrides` (generated file -> contents, as serverOrganismFiles keys them) render a changed
// generation from a scratch copy of the runtime's sources. Without a toolchain `missing` names it.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileName, tierDir } from "../../compose-gen";
import { HTMLTEMPLATE_MODULE, TEMPL_MODULE, type ServerOrgRuntime } from "../src/server-organisms";
import type { OrganismSpec } from "../../compose-gen/screens/src/index";
import { installSsrPlugin } from "./ssr";

export const ROOT = path.resolve(import.meta.dir, "..");
export const KIT = path.resolve(ROOT, "../kit");
export const REQUIRED = process.env.UI8KIT_REQUIRE_ALL_RUNTIMES === "1";
/** `children`: a plain string given as the organism's children (text: escaped on every runtime; Svelte gets it as a snippet of the
 *  escaped text, Vue as the default slot, templ as a component writing the escaped text, the server templates as the `children` variable) */
export type Case = { organism: string; props: unknown; children?: string };
export const quiet = <T,>(f: () => T): T => { const w = console.warn, e = console.error; console.warn = console.error = () => {}; try { return f(); } finally { console.warn = w; console.error = e; } };
const ok = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
const json = (cmd: string, args: string[], input: unknown, cwd?: string, env?: NodeJS.ProcessEnv) =>
  JSON.parse(execFileSync(cmd, args, { cwd, env, input: JSON.stringify(input), encoding: "utf8", maxBuffer: 1 << 30, stdio: ["pipe", "pipe", "inherit"] })) as string[];

const SRV = path.join(ROOT, "test/server");
const VENV_PY = path.join(SRV, ".venv/bin/python");
const PY = process.env.PYTHON ?? (existsSync(VENV_PY) ? VENV_PY : "python3");
const php = (): string | null => (ok("php", ["-v"]) && existsSync(path.join(SRV, "vendor/autoload.php")) ? null : "php or test/server/vendor missing (composer install -d packages/kit-compose/test/server)");
export const TEMPL = "v0.3.1070";

/** the runtime's sources (`<rt>/src` of kit-compose), or a scratch copy with the overrides written over it */
function sources<T>(rt: ServerOrgRuntime, overrides: Map<string, string> | undefined, f: (src: string, tmp: string | null) => T): T {
  if (!overrides?.size) return f(path.join(ROOT, `${rt}/src`), null);
  const tmp = mkdtempSync(path.join(tmpdir(), `kit-compose-${rt}-`));
  try {
    cpSync(path.join(ROOT, `${rt}/src`), path.join(tmp, "src"), { recursive: true });
    for (const [rel, body] of overrides) if (rel.startsWith(`${rt}/src/`)) writeFileSync(path.join(tmp, rel.slice(rt.length + 1)), body);
    return f(path.join(tmp, "src"), tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const phpRender = (rt: "twig" | "latte", ext: string, cases: Case[], overrides?: Map<string, string>) => sources(rt, overrides, (src) =>
  json("php", [path.join(SRV, "render-organisms.php"), rt, path.join(KIT, `${rt}/src`), src], cases.map((c) => ({ template: `blocks/${fileName(c.organism)}${ext}`, p: c.props, ...(c.children === undefined ? {} : { children: c.children }) }))));

/** a scratch Go module (templ generate writes *_templ.go next to the sources): kit module + kit-compose module + a main over the organisms */
function templRender(cases: Case[], overrides?: Map<string, string>): string[] {
  const tmp = mkdtempSync(path.join(tmpdir(), "kit-compose-org-templ-"));
  try {
    cpSync(path.join(KIT, "templ/src/ui"), path.join(tmp, "kitmod/ui"), { recursive: true });
    cpSync(path.join(KIT, "templ/src/utils"), path.join(tmp, "kitmod/utils"), { recursive: true });
    for (const f of ["go.mod", "go.sum"]) cpSync(path.join(ROOT, "templ/kitmod", f), path.join(tmp, "kitmod", f));
    for (const f of ["go.mod", "go.sum"]) cpSync(path.join(ROOT, "templ", f), path.join(tmp, f));
    cpSync(path.join(ROOT, "templ/src"), path.join(tmp, "src"), { recursive: true });
    for (const [rel, body] of overrides ?? []) if (rel.startsWith("templ/src/")) writeFileSync(path.join(tmp, rel.slice(6)), body);
    const names = [...new Set(cases.map((c) => c.organism))].sort();
    mkdirSync(path.join(tmp, "cmd"));
    writeFileSync(path.join(tmp, "cmd/main.go"), [`package main`, ``, `import (`, `\t"bufio"`, `\t"context"`, `\t"encoding/json"`, `\t"fmt"`, `\t"io"`, `\t"os"`, `\t"strings"`, ``, `\t"github.com/a-h/templ"`, ``, `\t"${TEMPL_MODULE}/src/blocks"`, `)`, ``,
      `type request struct {\n\tName     string          \`json:"name"\`\n\tProps    json.RawMessage \`json:"props"\`\n\tChildren *string         \`json:"children"\`\n}`, ``,
      `func component(name string, props []byte) (templ.Component, error) {`, `\tswitch name {`,
      ...names.flatMap((n) => [`\tcase ${JSON.stringify(n)}:`, `\t\tvar p blocks.${n}Props`, `\t\tif err := json.Unmarshal(props, &p); err != nil {`, `\t\t\treturn nil, err`, `\t\t}`, `\t\treturn blocks.${n}(p), nil`]),
      `\t}`, `\treturn nil, fmt.Errorf("unknown organism %s", name)`, `}`, ``,
      `func main() {`, `\tvar reqs []request`, `\tif err := json.NewDecoder(bufio.NewReader(os.Stdin)).Decode(&reqs); err != nil {`, `\t\tpanic(err)`, `\t}`,
      `\tout := make([]string, len(reqs))`, `\tfor i, r := range reqs {`, `\t\tc, err := component(r.Name, r.Props)`, `\t\tif err != nil {`, `\t\t\tout[i] = "ERROR: " + err.Error()`, `\t\t\tcontinue`, `\t\t}`,
      `\t\tctx := context.Background()`, `\t\tif r.Children != nil {`, `\t\t\ttext := *r.Children`,
      `\t\t\tctx = templ.WithChildren(ctx, templ.ComponentFunc(func(_ context.Context, w io.Writer) error {`, `\t\t\t\t_, err := io.WriteString(w, templ.EscapeString(text))`, `\t\t\t\treturn err`, `\t\t\t}))`, `\t\t}`,
      `\t\tvar b strings.Builder`, `\t\tif err := c.Render(ctx, &b); err != nil {`, `\t\t\tout[i] = "ERROR: " + err.Error()`, `\t\t\tcontinue`, `\t\t}`, `\t\tout[i] = b.String()`, `\t}`,
      `\t_ = json.NewEncoder(os.Stdout).Encode(out)`, `}`, ``].join("\n"));
    const env = { ...process.env, GOFLAGS: "-mod=mod" };
    execFileSync("go", ["run", `github.com/a-h/templ/cmd/templ@${TEMPL}`, "generate", "-path", tmp], { cwd: tmp, env, stdio: ["ignore", "ignore", "inherit"] });
    execFileSync("go", ["vet", "./..."], { cwd: tmp, env, stdio: ["ignore", "ignore", "inherit"] });
    return json("go", ["run", "./cmd"], cases.map((c) => ({ name: c.organism, props: c.props, ...(c.children === undefined ? {} : { children: c.children }) })), tmp, env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** a scratch Go module for html/template: kit module (packages/kit/htmltemplate/src) + kit-compose module + a main over the organisms */
export function htmlTemplateModule<T>(overrides: Map<string, string> | undefined, main: string, f: (tmp: string, env: NodeJS.ProcessEnv) => T): T {
  const tmp = mkdtempSync(path.join(tmpdir(), "kit-compose-htmltemplate-"));
  try {
    cpSync(path.join(KIT, "htmltemplate/src/ui"), path.join(tmp, "kitmod/ui"), { recursive: true });
    cpSync(path.join(KIT, "htmltemplate/src/utils"), path.join(tmp, "kitmod/utils"), { recursive: true });
    cpSync(path.join(ROOT, "htmltemplate/kitmod/go.mod"), path.join(tmp, "kitmod/go.mod"));
    cpSync(path.join(ROOT, "htmltemplate/go.mod"), path.join(tmp, "go.mod"));
    cpSync(path.join(ROOT, "htmltemplate/src"), path.join(tmp, "src"), { recursive: true });
    for (const [rel, body] of overrides ?? []) if (rel.startsWith("htmltemplate/src/")) writeFileSync(path.join(tmp, rel.slice(13)), body);
    mkdirSync(path.join(tmp, "cmd"));
    writeFileSync(path.join(tmp, "cmd/main.go"), main);
    const env = { ...process.env, GOFLAGS: "-mod=mod" };
    execFileSync("go", ["vet", "./..."], { cwd: tmp, env, stdio: ["ignore", "ignore", "inherit"] });
    return f(tmp, env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function htmlTemplateRender(cases: Case[], overrides?: Map<string, string>): string[] {
  const names = [...new Set(cases.map((c) => c.organism))].sort();
  const main = [`package main`, ``, `import (`, `\t"bufio"`, `\t"encoding/json"`, `\t"fmt"`, `\t"html/template"`, `\t"os"`, ``, `\t"${HTMLTEMPLATE_MODULE}/src/blocks"`, `)`, ``,
    `type request struct {\n\tName     string          \`json:"name"\`\n\tProps    json.RawMessage \`json:"props"\`\n\tChildren *string         \`json:"children"\`\n}`, ``,
    `func render(name string, props []byte, children template.HTML) (template.HTML, error) {`, `\tswitch name {`,
    ...names.flatMap((n) => [`\tcase ${JSON.stringify(n)}:`, `\t\tvar p blocks.${n}Props`, `\t\tif err := json.Unmarshal(props, &p); err != nil {`, `\t\t\treturn "", err`, `\t\t}`, `\t\tp.Children = children`, `\t\treturn blocks.${n}(p)`]),
    `\t}`, `\treturn "", fmt.Errorf("unknown organism %s", name)`, `}`, ``,
    `func main() {`, `\tvar reqs []request`, `\tif err := json.NewDecoder(bufio.NewReader(os.Stdin)).Decode(&reqs); err != nil {`, `\t\tpanic(err)`, `\t}`,
    `\tout := make([]string, len(reqs))`, `\tfor i, r := range reqs {`, `\t\tvar children template.HTML`, `\t\tif r.Children != nil {`, `\t\t\tchildren = template.HTML(template.HTMLEscapeString(*r.Children))`, `\t\t}`,
    `\t\th, err := render(r.Name, r.Props, children)`, `\t\tif err != nil {`, `\t\t\tout[i] = "ERROR: " + err.Error()`, `\t\t\tcontinue`, `\t\t}`, `\t\tout[i] = string(h)`, `\t}`,
    `\t_ = json.NewEncoder(os.Stdout).Encode(out)`, `}`, ``].join("\n");
  return htmlTemplateModule(overrides, main, (tmp, env) => json("go", ["run", "./cmd"], cases.map((c) => ({ name: c.organism, props: c.props, ...(c.children === undefined ? {} : { children: c.children }) })), tmp, env));
}

/** a scratch cargo workspace: the installed kit crate (packages/kit/minijinja/src) with kit-compose/minijinja/src laid over it (blocks/,
 *  compose/, icons/, the src/ext/{compose,organisms} extensions) + a bin over stdin; the target dir is kept between runs */
const MJ_MAIN = `use std::io::Read;

fn main() {
    // the organisms nest deep (include in include): a big stack, as a server thread would get for one render
    let worker = std::thread::Builder::new().stack_size(256 << 20).spawn(run).expect("thread");
    worker.join().expect("render thread");
}

fn run() {
    let mut src = String::new();
    std::io::stdin().read_to_string(&mut src).expect("stdin");
    let reqs: Vec<serde_json::Value> = serde_json::from_str(&src).expect("json");
    // the engine as Laravel Rust 0.2 sets it up (laravel-rust-http src/view/jinja.rs): SemiStrict, a formatter that prints
    // none as "" and bools as true/false, its own escaping, and escape/e filters that fail on undefined
    let mut env = minijinja::Environment::new();
    env.set_undefined_behavior(minijinja::UndefinedBehavior::SemiStrict);
    env.set_formatter(format);
    env.add_filter("escape", escape_filter);
    env.add_filter("e", escape_filter);
    ui8kit_minijinja::register(&mut env);
    let out: Vec<String> = reqs
        .iter()
        .map(|r| {
            let name = r["template"].as_str().unwrap_or("");
            let p = minijinja::Value::from_serialize(r.get("p").filter(|p| !p.is_null()).cloned().unwrap_or(serde_json::json!({})));
            // "markup": true gives children as trusted markup (Markup in Jinja2), else a plain string (escaped where printed)
            let markup = r.get("markup").and_then(|m| m.as_bool()).unwrap_or(false);
            let ctx = match r.get("children").and_then(|c| c.as_str()) {
                Some(c) if markup => minijinja::context! { p => p, children => minijinja::Value::from_safe_string(c.to_owned()) },
                Some(c) => minijinja::context! { p => p, children => c },
                None => minijinja::context! { p => p },
            };
            match env.get_template(name).and_then(|t| t.render(ctx)) {
                Ok(html) => html,
                Err(e) => {
                    let mut msg = format!("ERROR: {e}");
                    let mut cause = std::error::Error::source(&e);
                    while let Some(c) = cause {
                        msg.push_str(&format!(": {c}"));
                        cause = c.source();
                    }
                    msg
                }
            }
        })
        .collect();
    println!("{}", serde_json::to_string(&out).expect("json"));
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\\'', "&#039;")
}

fn format(out: &mut minijinja::Output<'_>, state: &minijinja::State<'_, '_>, v: &minijinja::Value) -> Result<(), minijinja::Error> {
    if v.is_none() {
        return Ok(());
    }
    if v.kind() == minijinja::value::ValueKind::Bool {
        return Ok(out.write_str(if v.is_true() { "true" } else { "false" })?);
    }
    if state.auto_escape() != minijinja::AutoEscape::Html || v.is_safe() {
        return minijinja::escape_formatter(out, state, v);
    }
    match v.as_str() {
        Some(t) => Ok(out.write_str(&escape(t))?),
        None => minijinja::escape_formatter(out, state, v),
    }
}

fn escape_filter(v: &minijinja::Value) -> Result<minijinja::Value, minijinja::Error> {
    if v.is_safe() {
        return Ok(v.clone());
    }
    if v.is_undefined() {
        return Err(minijinja::Error::from(minijinja::ErrorKind::UndefinedError));
    }
    let t = if v.is_none() { String::new() } else { v.to_string() };
    Ok(minijinja::Value::from_safe_string(escape(&t)))
}
`;
/** renders `{template, p, children?, markup?}` requests (templates by their crate path) through the MiniJinja harness */
export function minijinjaRun(reqs: unknown[], overrides?: Map<string, string>): string[] {
  const tmp = path.join(tmpdir(), "kit-compose-minijinja");
  rmSync(path.join(tmp, "kit"), { recursive: true, force: true });
  cpSync(path.join(KIT, "minijinja/src"), path.join(tmp, "kit"), { recursive: true });
  cpSync(path.join(ROOT, "minijinja/src"), path.join(tmp, "kit"), { recursive: true });
  for (const [rel, body] of overrides ?? []) if (rel.startsWith("minijinja/src/")) { const f = path.join(tmp, "kit", rel.slice(14)); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, body); }
  mkdirSync(path.join(tmp, "bin/src"), { recursive: true });
  writeFileSync(path.join(tmp, "bin/Cargo.toml"), `[package]\nname = "render-organisms"\nversion = "0.0.0"\nedition = "2021"\npublish = false\n\n[workspace]\n\n[dependencies]\nminijinja = { version = "2.24", features = ["preserve_order"] }\nserde_json = { version = "1", features = ["preserve_order"] }\nui8kit_minijinja = { path = "../kit" }\n`);
  writeFileSync(path.join(tmp, "bin/src/main.rs"), MJ_MAIN);
  const env = { ...process.env, CARGO_TARGET_DIR: path.join(tmp, "target") };
  execFileSync("cargo", ["build", "--release", "--quiet"], { cwd: path.join(tmp, "bin"), env, stdio: ["ignore", "ignore", "inherit"] });
  return json(path.join(tmp, "target/release/render-organisms"), [], reqs);
}
const minijinjaRender = (cases: Case[], overrides?: Map<string, string>) =>
  minijinjaRun(cases.map((c) => ({ template: `blocks/${fileName(c.organism)}.html`, p: c.props, ...(c.children === undefined ? {} : { children: c.children }) })), overrides);

export const SERVER: Record<ServerOrgRuntime, { missing: () => string | null; render: (cases: Case[], overrides?: Map<string, string>) => string[] }> = {
  jinja2: {
    missing: () => (ok(PY, ["-c", "import jinja2"]) ? null : `${PY} with Jinja2 not found`),
    render: (cases, overrides) => sources("jinja2", overrides, (src) =>
      json(PY, [path.join(SRV, "render-organisms.py"), path.join(KIT, "jinja2/src"), src], cases.map((c) => ({ template: `blocks/${fileName(c.organism)}.html.j2`, p: c.props, ...(c.children === undefined ? {} : { children: c.children }) })))),
  },
  minijinja: { missing: () => (ok("cargo", ["--version"]) && existsSync(path.join(KIT, "minijinja/src/Cargo.toml")) ? null : "cargo or packages/kit/minijinja/src missing"), render: minijinjaRender },
  twig: { missing: php, render: (cases, overrides) => phpRender("twig", ".html.twig", cases, overrides) },
  latte: { missing: php, render: (cases, overrides) => phpRender("latte", ".latte", cases, overrides) },
  templ: { missing: () => (ok("go", ["version"]) ? null : "go not found"), render: templRender },
  htmltemplate: { missing: () => (ok("go", ["version"]) ? null : "go not found"), render: htmlTemplateRender },
};

export const JS_RT = ["react", "svelte", "vue", "solid"] as const;
/** a renderer of the JS runtimes over the kit-compose sources (a failure is "ERROR: <message>"); `file` renders another file of src (no extension) */
export async function jsRenderer(organisms: OrganismSpec[]): Promise<(rt: (typeof JS_RT)[number], c: Case, file?: string) => Promise<string>> {
  installSsrPlugin();
  const { render } = await import("svelte/server");
  const { createRawSnippet } = await import("svelte");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const { createSSRApp, h } = await import("vue");
  const { renderToString: vueSSR } = await import("@vue/server-renderer");
  const { createComponent } = await import("solid-js");
  const { renderToString: solidSSR } = await import("solid-js/web");
  const R = (await import("../react/src/organisms")) as Record<string, ComponentType<Record<string, unknown>>>;
  const L = (await import("../solid/src/organisms")) as Record<string, unknown>;
  const byName = Object.fromEntries(organisms.map((o) => [o.name, o]));
  return async (rt, c, file) => {
    const o = byName[c.organism]!;
    const rel = file ?? `${tierDir(o.id)}/${fileName(o.name)}`;
    const text = c.children;
    const props = { ...(c.props as Record<string, unknown>), ...(text === undefined ? {} : { children: text }) } as Record<string, unknown> & { className?: string };
    const { className, ...rest } = props;
    const other = { ...rest, ...(className ? { class: className } : {}) };
    try {
      if (rt === "react") { const C = file ? (await import(`../react/src/${rel}.tsx`))[c.organism] : R[c.organism]; return quiet(() => renderToStaticMarkup(createElement(C!, props))); }
      if (rt === "svelte") { const S = (await import(`../svelte/src/${rel}.svelte`)).default; return quiet(() => render(S, { props: text === undefined ? other : { ...other, children: createRawSnippet(() => ({ render: () => esc(text) })) } }).body); }
      if (rt === "vue") {
        const V = (await import(`../vue/src/${rel}.vue`)).default;
        const w = console.warn; console.warn = () => {};
        const { children: _text, ...attrs } = other;
        const app = createSSRApp({ render: () => (text === undefined ? h(V, other) : h(V, attrs, { default: () => text })) });
        let failed: unknown;
        app.config.errorHandler = (e) => { failed ??= e; };
        try { const html = await vueSSR(app); if (failed) throw failed; return html; } finally { console.warn = w; }
      }
      const C = file ? (await import(`../solid/src/${rel}.tsx`))[c.organism] : L[c.organism];
      return quiet(() => solidSSR(() => createComponent(C as never, other as never)).replace(/ data-hk="[^"]*"/g, ""));
    } catch (e) {
      return `ERROR: ${(e as Error).message}`;
    }
  };
}
