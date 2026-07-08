// The right-hand bar: one card per named distribution, showing a small PDF
// chart (with lightly labelled axes and a mean marker) and the variable name
// underneath it.
import { compactNumber } from "./format";
import type { DistSummary } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const W = 200;
const H = 52;

interface Scale {
  px: (x: number) => number;
  py: (y: number) => number;
}

function scaleFor(xs: number[], ys: number[]): Scale {
  const minX = xs[0];
  const spanX = xs[xs.length - 1] - minX || 1;
  const maxY = Math.max(...ys) || 1;
  return {
    px: (x) => ((x - minX) / spanX) * W,
    py: (y) => H - (y / maxY) * H,
  };
}

function areaPath(xs: number[], ys: number[], s: Scale): string {
  let d = `M 0 ${H}`;
  for (let i = 0; i < xs.length; i++) d += ` L ${s.px(xs[i]).toFixed(1)} ${s.py(ys[i]).toFixed(1)}`;
  return d + ` L ${W} ${H} Z`;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

export class DistPanel {
  constructor(private readonly root: HTMLElement) {
    root.classList.add("distbar");
    this.render([]);
  }

  render(dists: DistSummary[]): void {
    if (!dists.length) {
      const empty = document.createElement("div");
      empty.className = "distbar-empty";
      empty.textContent = "Distributions appear here as you define them.";
      this.root.replaceChildren(empty);
      return;
    }
    this.root.replaceChildren(...dists.map((d) => this.card(d)));
  }

  private card(d: DistSummary): HTMLElement {
    const card = document.createElement("div");
    card.className = "dist-card";

    // Plot area: rotated y-axis label + chart + x-axis tick labels.
    const plot = document.createElement("div");
    plot.className = "dist-plot";

    const yLabel = document.createElement("div");
    yLabel.className = "dist-ylabel";
    yLabel.textContent = "density";

    const main = document.createElement("div");
    main.className = "dist-plot-main";

    const svg = svgEl("svg", {
      class: "dist-chart",
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: "none",
    });
    if (d.xs.length >= 2) {
      const s = scaleFor(d.xs, d.ys);
      svg.appendChild(svgEl("path", { class: "dist-area", d: areaPath(d.xs, d.ys, s) }));
      // Mean marker: a dashed vertical line at the mean.
      if (isFinite(d.mean)) {
        const mx = Math.max(0, Math.min(W, s.px(d.mean))).toFixed(1);
        svg.appendChild(
          svgEl("line", { class: "dist-mean", x1: mx, y1: "0", x2: mx, y2: String(H) })
        );
      }
    }

    const xaxis = document.createElement("div");
    xaxis.className = "dist-xaxis";
    const lo = document.createElement("span");
    lo.textContent = d.xs.length ? compactNumber(d.xs[0]) : "";
    const hi = document.createElement("span");
    hi.textContent = d.xs.length ? compactNumber(d.xs[d.xs.length - 1]) : "";
    xaxis.append(lo, hi);

    main.append(svg, xaxis);
    plot.append(yLabel, main);

    const name = document.createElement("div");
    name.className = "dist-name";
    name.textContent = d.name;

    const stat = document.createElement("div");
    stat.className = "dist-stat";
    stat.textContent = `mean ${compactNumber(d.mean)} · 90% ${compactNumber(d.p5)}–${compactNumber(d.p95)}`;

    card.append(plot, name, stat);
    return card;
  }
}
