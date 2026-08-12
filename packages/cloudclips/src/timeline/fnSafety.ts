/**
 * Closure analysis for function-valued tween properties.
 *
 * GSAP function-based values (`x: (i) => -(i - 4.5) * 9`) are common and are
 * safe to re-emit verbatim when the function is *self-contained* — it reads only
 * its own parameters, its own locals, and a small set of deterministic globals.
 * A function that reads an outer binding (`onUpdate: () => el.textContent = fmt(c.v)`)
 * carries a closure that replay would break, and must not be re-emitted.
 */

import { parse } from "acorn";

/** Globals a replayed function may reference without carrying a closure. */
const SAFE_GLOBALS = new Set([
  "Math",
  "Number",
  "String",
  "Boolean",
  "Array",
  "Object",
  "JSON",
  "parseInt",
  "parseFloat",
  "isNaN",
  "isFinite",
  "undefined",
  "NaN",
  "Infinity",
  "gsap",
  "this",
  "arguments",
]);

export interface FnSafety {
  readonly safe: boolean;
  /** Identifiers the function reads from an enclosing scope. */
  readonly freeIdentifiers: readonly string[];
  /** Set when the source could not be parsed. */
  readonly parseError?: string;
}

interface Node {
  type: string;
  [k: string]: unknown;
}

/**
 * Decide whether a function's source can be replayed outside its original scope.
 * Conservative: anything unparseable, or any unrecognised free identifier, is unsafe.
 */
export function analyzeFunctionSource(source: string): FnSafety {
  let program: Node;
  try {
    // Wrap so both `function (i) {…}` and `(i) => …` parse as an expression.
    program = parse(`(${source})`, { ecmaVersion: 2022 }) as unknown as Node;
  } catch (err) {
    return {
      safe: false,
      freeIdentifiers: [],
      parseError: err instanceof Error ? err.message : String(err),
    };
  }

  const bound = new Set<string>();
  const read = new Set<string>();

  // one arm per destructuring-pattern node type.
  // fallow-ignore-next-line complexity
  const declarePattern = (node: Node | null | undefined): void => {
    if (!node) return;
    switch (node.type) {
      case "Identifier":
        bound.add(node["name"] as string);
        break;
      case "ObjectPattern":
        for (const p of (node["properties"] as Node[]) ?? []) {
          declarePattern((p["value"] ?? p["argument"]) as Node);
        }
        break;
      case "ArrayPattern":
        for (const e of (node["elements"] as (Node | null)[]) ?? []) declarePattern(e);
        break;
      case "AssignmentPattern":
        declarePattern(node["left"] as Node);
        walk(node["right"] as Node);
        break;
      case "RestElement":
        declarePattern(node["argument"] as Node);
        break;
      default:
        break;
    }
  };

  // one switch arm per AST node kind that
  // binds or reads an identifier; splitting it hides the scope rules it encodes.
  // fallow-ignore-next-line complexity
  const walk = (node: Node | null | undefined): void => {
    if (!node || typeof node.type !== "string") return;

    switch (node.type) {
      case "Identifier":
        read.add(node["name"] as string);
        return;
      case "MemberExpression": {
        walk(node["object"] as Node);
        // Only a computed key is an identifier read; `a.b` never reads `b`.
        if (node["computed"] === true) walk(node["property"] as Node);
        return;
      }
      case "Property": {
        if (node["computed"] === true) walk(node["key"] as Node);
        walk(node["value"] as Node);
        return;
      }
      case "FunctionExpression":
      case "FunctionDeclaration":
      case "ArrowFunctionExpression": {
        if (node["id"]) declarePattern(node["id"] as Node);
        for (const p of (node["params"] as Node[]) ?? []) declarePattern(p);
        walk(node["body"] as Node);
        return;
      }
      case "VariableDeclarator": {
        declarePattern(node["id"] as Node);
        walk(node["init"] as Node);
        return;
      }
      default:
        break;
    }

    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end" || key === "loc") continue;
      const child = node[key];
      if (Array.isArray(child)) for (const c of child) walk(c as Node);
      else if (child && typeof child === "object") walk(child as Node);
    }
  };

  walk(program);

  const free = [...read].filter((name) => !bound.has(name) && !SAFE_GLOBALS.has(name)).sort();
  return { safe: free.length === 0, freeIdentifiers: free };
}
