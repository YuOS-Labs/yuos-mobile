#!/usr/bin/env node
/**
 * Patches react-native-css-interop's box-shadow support.
 *
 * Two separate bugs are fixed here:
 *
 * 1. Switch-case fallthrough — `case "box-shadow"` had no `return`, so it fell
 *    through to `case "aspect-ratio"` and threw:
 *      TypeError: Cannot read properties of undefined (reading '0')
 *        at parseAspectRatio
 *
 * 2. box-shadow never actually rendered on native. The upstream implementation:
 *      - bailed out entirely when a shadow had more than one layer, and
 *      - for single layers only set `shadowColor` + `shadowRadius`, where the
 *        radius was read from `spread` (almost always 0) and `shadowOpacity` /
 *        `shadowOffset` were never set at all.
 *    Since RN defaults `shadowOpacity` to 0, every `shadow-*` class rendered
 *    nothing. Our Tailwind scale is entirely multi-layer, so all of
 *    `shadow-sm|md|lg|xl` silently produced flat surfaces on iOS and Android.
 *
 * The replacement collapses a multi-layer CSS shadow into the single shadow RN
 * supports: it keeps the broadest layer (largest blur) for geometry and
 * composites the alpha of every layer so density is preserved. CSS blur is a
 * Gaussian diameter while iOS `shadowRadius` is the sigma, hence blur / 2.
 *
 * Runs as a postinstall script. Safe to run repeatedly.
 */
const fs = require('fs');
const path = require('path');

const filePath = path.join(
  __dirname,
  '..',
  'node_modules',
  'react-native-css-interop',
  'dist',
  'css-to-rn',
  'parseDeclaration.js',
);

if (!fs.existsSync(filePath)) {
  console.log('[patch-css-interop] File not found, skipping.');
  process.exit(0);
}

let code = fs.readFileSync(filePath, 'utf8');
const before = code;

/* ── Fix 1: switch-case fallthrough ─────────────────────────────────── */
const FALLTHROUGH_RE =
  /case "box-shadow": \{\s*\n(\s*)parseBoxShadow\(declaration\.value, parseOptions\);\s*\n(\s*)\}/;

if (FALLTHROUGH_RE.test(code)) {
  code = code.replace(
    FALLTHROUGH_RE,
    (_m, inner, outer) =>
      `case "box-shadow": {\n${inner}parseBoxShadow(declaration.value, parseOptions);\n${inner}return;\n${outer}}`,
  );
}

/* ── Fix 2: real box-shadow → RN shadow props ───────────────────────── */
const IMPL = `function parseBoxShadow(boxShadows, options) {
    const layers = (boxShadows || []).filter(function (s) { return s && !s.inset; });
    if (layers.length === 0) {
        return;
    }
    function lengthOf(l) {
        return l && l.type === "value" && l.value && typeof l.value.value === "number"
            ? l.value.value
            : 0;
    }
    // RN supports one shadow: keep the broadest layer for geometry.
    let main = layers[0];
    for (const layer of layers) {
        if (lengthOf(layer.blur) > lengthOf(main.blur)) {
            main = layer;
        }
    }
    // Composite every layer's alpha so dropping layers doesn't wash it out.
    let inverse = 1;
    for (const layer of layers) {
        const a = layer.color && typeof layer.color.alpha === "number" ? layer.color.alpha : 1;
        inverse *= 1 - Math.max(0, Math.min(1, a));
    }
    const opacity = Math.round((1 - inverse) * 1000) / 1000;
    const c = main.color || {};
    const color = c.type === "rgb"
        ? "rgb(" + Math.round(c.r) + ", " + Math.round(c.g) + ", " + Math.round(c.b) + ")"
        : "#000000";
    const x = lengthOf(main.xOffset);
    const y = lengthOf(main.yOffset);
    const blur = lengthOf(main.blur);
    options.addStyleProp("shadowColor", color);
    options.addStyleProp("shadowOffset", { width: x, height: y });
    options.addStyleProp("shadowRadius", blur / 2);
    options.addStyleProp("shadowOpacity", opacity);
    options.addStyleProp("elevation", Math.max(1, Math.min(24, Math.round(Math.abs(y) + blur / 3))));
}`;

const IMPL_RE = /function parseBoxShadow\(boxShadows, options\) \{[\s\S]*?\n\}/;

if (!IMPL_RE.test(code)) {
  console.log('[patch-css-interop] parseBoxShadow not found — library may have changed. Skipping.');
  process.exit(0);
}

code = code.replace(IMPL_RE, IMPL);

if (code === before) {
  console.log('[patch-css-interop] Already patched.');
  process.exit(0);
}

fs.writeFileSync(filePath, code);
console.log('[patch-css-interop] Patched box-shadow: fallthrough + native shadow rendering.');
