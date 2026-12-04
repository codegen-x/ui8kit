// MiniJinja (Rust) from the Jinja2 generation: the same templates with the `.html` extension of the minijinja kit (the
// templates are written in the subset both engines share: no Python methods, no macro kwargs), the same JSON data, and Rust
// extensions of the kit crate in place of the Python helpers (`src/src/ext/<name>/mod.rs`, compiled in by the kit build.rs).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** `jinja2/src/<rel>` -> `minijinja/src/<rel>`: *.html.j2 -> *.html (paths and includes), JSON as is, Python dropped */
export function deriveMinijinja(files: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>(), problems: string[] = [];
  for (const [rel, body] of files) {
    if (!rel.startsWith("jinja2/src/")) continue;
    const sub = rel.slice("jinja2/src/".length);
    if (sub.endsWith(".py")) continue;
    if (sub.endsWith(".json")) { out.set(`minijinja/src/${sub}`, body); continue; }
    if (!sub.endsWith(".html.j2")) { problems.push(`${rel}: no MiniJinja counterpart`); continue; }
    const src = body.replace(/\.html\.j2\b/g, ".html");
    // Python methods (dict.update, .items(), …) do not exist in MiniJinja: helpers (compose_merge, og_merge) do that work
    const py = src.match(/\.(update|items|keys|values|append|get|pop|setdefault|split|strip|lower|upper|startswith|endswith|format)\(/);
    if (py) problems.push(`${rel}: Python method ${py[0]}`);
    out.set(`minijinja/src/${sub.replace(/\.html\.j2$/, ".html")}`, src);
  }
  if (problems.length) throw new Error(`minijinja:\n${problems.join("\n")}`);
  return out;
}

/** a Rust extension module of the kit crate: `minijinja/src/src/ext/<name>/<file>` with the generated-by header */
export function rustExt(name: string, dir: string, head: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".rs")).sort())
    out.set(`minijinja/src/src/ext/${name}/${f}`, `// ${head}\n${readFileSync(path.join(dir, f), "utf8")}`);
  return out;
}
