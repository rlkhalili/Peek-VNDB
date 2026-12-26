// matches the popup to the user's vndb theme

const DARK = { r: 27, g: 27, b: 31, a: 1 };
const LIGHT = { r: 255, g: 255, b: 255, a: 1 };

// our amber, first readable one wins
const ACCENT_SHADES = [
  { r: 224, g: 145, b: 58, a: 1 },
  { r: 166, g: 84, b: 16, a: 1 },
  { r: 245, g: 184, b: 112, a: 1 },
  { r: 112, g: 52, b: 4, a: 1 },
  { r: 255, g: 222, b: 176, a: 1 },
  { r: 66, g: 28, b: 0, a: 1 },
];
// 4.5 is the usual minimum but it makes the amber look brown
const READABLE_CONTRAST = 4;

function parseColor(text) {
  if (!text.startsWith("rgb")) return null;
  const [r, g, b, a = 1] = text.match(/[\d.]+/g).map(Number);
  return { r, g, b, a };
}

function toCss({ r, g, b }) {
  return `rgb(${r} ${g} ${b})`;
}

function blend(top, bottom) {
  const mix = (key) => Math.round(top[key] * top.a + bottom[key] * (1 - top.a));
  return { r: mix("r"), g: mix("g"), b: mix("b"), a: 1 };
}

// wcag formulas
function luminance({ r, g, b }) {
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function likelyBackground(text) {
  return contrast(text, DARK) > contrast(text, LIGHT) ? DARK : LIGHT;
}

// vndb's boxes are see-through, so stack the layers
function backgroundBehind(node, fallback) {
  const layers = [];
  for (let current = node; current; current = current.parentElement) {
    const color = parseColor(getComputedStyle(current).backgroundColor);
    if (!color || color.a === 0) continue;
    layers.push(color);
    if (color.a === 1) break;
  }
  return layers.reduceRight((below, layer) => blend(layer, below), fallback);
}

function accentFor(background) {
  const onBackground = (shade) => contrast(shade, background);
  return (
    ACCENT_SHADES.find((shade) => onBackground(shade) >= READABLE_CONTRAST) ??
    ACCENT_SHADES.reduce((a, b) => (onBackground(a) >= onBackground(b) ? a : b))
  );
}

function applyPageTheme() {
  const probe = element("div");
  probe.style.cssText = "display: none; background-color: var(--blendbg)";
  document.body.append(probe);
  const text = parseColor(getComputedStyle(document.body).color) ?? DARK;
  const background = backgroundBehind(probe, likelyBackground(text));
  probe.remove();
  document.documentElement.style.setProperty("--peek-accent", toCss(accentFor(background)));
}

function applyPopupTheme(link) {
  const text = parseColor(getComputedStyle(link.parentElement ?? link).color);
  if (!text) return;

  let background = backgroundBehind(link, likelyBackground(text));
  // text would be unreadable, so there's probably a background image. use plain dark or light
  if (contrast(text, background) < 3) background = likelyBackground(text);

  popup.style.setProperty("--peek-bg", toCss(background));
  popup.style.setProperty("--peek-text", toCss(text));
  popup.style.setProperty("--peek-accent", toCss(accentFor(background)));
  popup.style.setProperty("--peek-font", getComputedStyle(document.body).fontFamily);
}
